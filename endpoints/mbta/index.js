const protobuf = require("protobufjs");

require("dotenv").config();

const loadingValuesDict = {
  1: "MANY_SEATS_AVAILABLE",
  2: "FEW_SEATS_AVAILABLE",
  3: "STANDING_ROOM_ONLY",
  4: "CRUSHED_STANDING_ROOM_ONLY",
  5: "FULL",
  6: "NOT_ACCEPTING_PASSENGERS",
  7: "NO_DATA_AVAILABLE",
  8: "NOT_BOARDABLE"
};

const update = async () => {
  const gtfsRealtimeRoot = await protobuf.load("gtfs-realtime-MTARR.proto");
  const FeedMessage = gtfsRealtimeRoot.lookupType("transit_realtime.FeedMessage");

  const lastUpdatedDate = new Date();
  const lastUpdated = lastUpdatedDate.toISOString();

  let cancelledTrains = {};

  try {
    const [tripUpdatesData, vehiclePositionsData, alertsData] = await Promise.all(
      [
        `https://cdn.mbta.com/realtime/TripUpdates.pb`,
        `https://cdn.mbta.com/realtime/VehiclePositions.pb`,
        `https://cdn.mbta.com/realtime/Alerts.pb`
      ].map((url) =>
        fetch(url)
          .then((res) => res.arrayBuffer())
          .then((arrayBuffer) => FeedMessage.decode(new Uint8Array(arrayBuffer)))
      )
    );

    let vehiclePositionsDict = {};
    let vehicleConsists = {};
    let vehicleTripToID = {};
    let vehicleIDToTrip = {};
    vehiclePositionsData.entity.forEach((position) => {
      if (position.id.startsWith("y")) return;

      const consist = position.vehicle?.multiCarriageDetails ?? [
        { label: position.vehicle?.vehicle?.id ?? "NULL", occupancyStatus: 7 }
      ];

      if (position.vehicle) {
        if (position.vehicle.trip) {
          vehicleTripToID[position.vehicle.trip.tripId] = position.vehicle.vehicle.id;
        }

        if (position.vehicle.vehicle && position.vehicle.position) {
          vehiclePositionsDict[position.vehicle.vehicle.id] = position.vehicle.position;
          vehicleIDToTrip[position.vehicle.vehicle.id] = position.vehicle.vehicle.label;
        }

        vehicleConsists[position.vehicle.vehicle.id] = consist;
      }
    });

    const [staticStopsData, staticRoutesData, busSchData, subwaySchData, crSchData, ferrySchData] = await Promise.all(
      [
        "https://gtfs.piemadd.com/data/mbta/stops.json",
        "https://gtfs.piemadd.com/data/mbta/routes.json",
        "http://localhost:3000/gtfs_sch_acc/mbta_bus/scheduledVehicles",
        "http://localhost:3000/gtfs_sch_acc/mbta_subway/scheduledVehicles",
        "http://localhost:3000/gtfs_sch_acc/mbta_cr/scheduledVehicles",
        "http://localhost:3000/gtfs_sch_acc/mbta_ferry/scheduledVehicles"
      ].map((url) => fetch(url).then((res) => res.json()))
    );

    const feeds = [
      { name: "buses", types: ["3"], scheduled: busSchData },
      { name: "trains", types: ["0", "1", "2"], scheduled: { ...subwaySchData, ...crSchData } },
      //{ name: "trains", types: ["2"], scheduled: { ...crSchData } },
      { name: "ferries", types: ["4"], scheduled: ferrySchData }
    ];

    const shouldUsePlatforms = { 2: true };
    const shouldUseSchedules = { 2: true, 4: true };
    const shouldRemoveLineFromRouteName = { 2: true };
    const shouldDisplayTrainNumOnScheduled = { 2: true };

    const directionsSourceDict = {
      0: [
        { routes: ["Mattapan"], directions: { Outbound_Inbound: ["*"] } },
        {
          routes: ["Green-B", "Green-C", "Green-D", "Green-E"],
          directions: {
            Eastbound_Westbound: [
              "place-mdftf",
              "place-balsq",
              "place-mgngl",
              "place-esomr",
              "place-lech",
              "place-unsqu"
            ],
            Southbound_Northbound: ["place-north", "place-haeci", "place-gover", "place-pktrm", "place-boyls"],
            Westbound_Eastbound: ["*"]
          }
        }
      ],
      1: [
        { routes: ["Red", "Orange"], directions: { Southbound_Northbound: ["*"] } },
        {
          routes: ["Red"],
          directions: {
            Westbound_Eastbound: [
              "place-aflcl",
              "place-davis",
              "place-harsq",
              "place-cntsq",
              "place-knncl",
              "place-chmnl",
              "place-pktrm",
              "place-dwnxg",
              "place-sstat"
            ]
          }
        },
        { routes: ["Blue"], directions: { Westbound_Eastbound: ["*"] } },
        {
          routes: ["Orange", "Red"],
          directions: {
            Outbound_Inbound: [
              "place-asmnl",
              "place-jfk",
              "place-qnctr",
              "place-brntn",
              "NOW_ORANGE",
              "place-fori",
              "place-rugg",
              "place-bbsta"
            ],
            Inbound_Outbound: ["place-mlmnl", "place-ogmnl"]
          }
        }
      ],
      2: [{ routes: ["*"], directions: { Outbound_Inbound: ["*"] } }],
      4: [{ routes: ["*"], directions: { Ferry_Ferry: ["*"] } }]
    };

    const trainNumberConversion = {
      0: (tripID, consist) => (consist && consist.length > 0 ? consist[0]?.label : tripID),
      1: (tripID, consist) => (consist && consist.length > 0 ? consist[0]?.label : tripID),
      2: (tripID, consist) => tripID.split("-")[2],
      4: (tripID, consist) => (consist && consist.length > 0 ? consist[0]?.label : tripID)
    };
    const trainNumberToDirectionID = { 2: (tripID) => 1 - (parseInt(tripID) % 2) };

    const processFeed = (routeTypes, scheduledVehicles, disabled) => {
      let transitStatusV1 = { trains: {}, stations: {}, lines: {}, alerts: [] };

      if (disabled) return transitStatusV1;

      const directionsDict = {};

      //preprocessing destinations into directionsDict
      Object.values(staticRoutesData)
        .filter((route) => routeTypes.includes(route.routeType))
        .forEach((route) => {
          let thisRouteStations = {};
          let thisRouteWildcard = null;

          //adding set directions
          directionsSourceDict[route.routeType].forEach((directionsParentGroup) => {
            if (directionsParentGroup.routes.includes(route.routeID) || directionsParentGroup.routes.includes("*")) {
              Object.keys(directionsParentGroup.directions).forEach((directionsGroupKey) => {
                const directionsGroupArray = directionsGroupKey.split("_");

                // going through each station for this pair of destinations
                directionsParentGroup.directions[directionsGroupKey].forEach((stationID) => {
                  if (stationID == "*") {
                    thisRouteWildcard = directionsGroupArray;
                  } else {
                    if (!thisRouteStations[stationID]) thisRouteStations[stationID] = [];
                    thisRouteStations[stationID].push(...directionsGroupArray);
                  }
                });
              });
            }
          });

          //adding wildcard to any unset
          route.routeStations.forEach((stationID) => {
            if (!thisRouteStations[stationID] || Object.keys(thisRouteStations[stationID]).length == 0)
              thisRouteStations[stationID] = thisRouteWildcard;
          });

          //adding to full dict
          directionsDict[route.routeID] = thisRouteStations;
        });

      // adding routes and stationsrouteType
      Object.values(staticRoutesData)
        .filter((route) => routeTypes.includes(route.routeType))
        .forEach((route) => {
          transitStatusV1.lines[route.routeID] = {
            lineCode: route.routeID,
            lineNameShort: route.routeLongName,
            lineNameLong: route.routeLongName,
            routeColor: route.routeColor,
            routeTextColor: route.routeTextColor,
            stations: route.routeStations,
            hasActiveTrains: false
          };

          route.routeStations.forEach((stopID) => {
            //adding stations to transitStatusV1 object
            if (!transitStatusV1.stations[stopID]) {
              const stop = staticStopsData[stopID];
              transitStatusV1.stations[stopID] = {
                stationID: stopID,
                stationName: stop.stopName,
                lat: stop.stopLat,
                lon: stop.stopLon,
                destinations: {}
              };
            }

            //adding destinatons
            (directionsDict[route.routeID]?.[stopID] ?? []).forEach((direction) => {
              transitStatusV1.stations[stopID].destinations[direction] = { trains: [] };
            });
          });
        });

      // grabbing headsigns because jeff wants them in the tracking
      let headsignsPerVehicleAndStation = {};
      const sortedScheduledVehicleNumbers = Object.keys(scheduledVehicles).sort((aTrip, bTrip) => {
        return scheduledVehicles[aTrip].predictions[0].actualETA - scheduledVehicles[bTrip].predictions[0].actualETA;
      });
      sortedScheduledVehicleNumbers.forEach((runNumber) => {
        const train = scheduledVehicles[runNumber];

        headsignsPerVehicleAndStation[runNumber] = {};
        train.predictions.forEach(
          (station) => (headsignsPerVehicleAndStation[runNumber][station.stationID] = station.headsign)
        );
      });

      //adding trains to transitStatusV1 object
      tripUpdatesData.entity.forEach((train, i) => {
        if (train.vehicle) return; // position

        const trainRoute = staticRoutesData[train.tripUpdate?.trip?.routeId];

        if (!transitStatusV1.lines[trainRoute.routeID]) return; // route doesn't exist, likely wrong type

        const runNumber = train.tripUpdate?.trip?.tripId;
        if (!runNumber) return;

        const finalStopID = train.tripUpdate?.stopTimeUpdate?.at(-1)?.stopId;
        const currentTrainHeadsignOrDestination =
          (headsignsPerVehicleAndStation[runNumber]?.[train.tripUpdate?.stopTimeUpdate?.[0].stopId] ?? finalStopID)
            ? staticStopsData[finalStopID].stopName
            : (trainRoute.routeTrips[train.tripUpdate?.trip?.tripId]?.headsign ?? "Unknown");
        const trainDirection = train.tripUpdate?.trip?.directionId;

        if (train.tripUpdate?.trip?.scheduleRelationship == 3) {
          cancelledTrains[runNumber] = true;
          return;
        }

        const position = vehiclePositionsDict[vehicleTripToID[train.tripUpdate?.trip?.tripId]] ?? {
          latitude: 0,
          longitude: 0,
          bearing: 0,
          fake: true
        };

        const consist = vehicleConsists[vehicleTripToID[train.tripUpdate?.trip?.tripId]];

        delete vehiclePositionsDict[vehicleTripToID[train.tripUpdate?.trip?.tripId]];

        const isScheduled = position.latitude == 0 && position.longitude == 0 && position.bearing == 0;

        let finalTrain = {
          lat: position.latitude,
          lon: position.longitude,
          heading: position.bearing,
          displayNumber:
            (!isScheduled || shouldDisplayTrainNumOnScheduled[trainRoute.routeType]) &&
            trainNumberConversion[trainRoute.routeType]
              ? trainNumberConversion[trainRoute.routeType](runNumber, consist)
              : "",
          realTime: !isScheduled,
          deadMileage: isScheduled,
          line: shouldRemoveLineFromRouteName[trainRoute.routeType]
            ? trainRoute.routeLongName.replace(" Line", "")
            : trainRoute.routeLongName,
          lineCode: train.tripUpdate?.trip?.routeId,
          lineColor: trainRoute.routeColor,
          lineTextColor: trainRoute.routeTextColor,
          dest: currentTrainHeadsignOrDestination,
          predictions: [],
          type: "train",
          extra: {
            holidayChristmas: false,
            cabCar: consist && consist.length > 0 ? consist[0].label : vehicleTripToID[train.tripUpdate?.trip?.tripId],
            consist: consist
              ? consist.map((car) => {
                  return { type: null, number: car.label, loading: loadingValuesDict[car.occupancyStatus] };
                })
              : null,
            engine: null,
            routeType: trainRoute.routeType
          }
        };

        let trainHasValidStops = false; // gauging whether we can remove noeta stops

        //adding predictions to transitStatusV1 object
        train.tripUpdate?.stopTimeUpdate?.reverse().forEach((stop, i) => {
          const arr = stop.arrival ? new Date(stop.arrival.time?.low).valueOf() : 0;
          const dep = stop.departure ? new Date(stop.departure.time?.low).valueOf() : 0;
          const time = Math.max(arr, dep) * 1000;

          const actualStopID =
            staticStopsData[stop.stopId]?.parentStation?.length > 0
              ? staticStopsData[stop.stopId]?.parentStation
              : stop.stopId;

          const platform =
            shouldUsePlatforms[trainRoute.routeType] && stop.stopId.split("-").length > 2
              ? stop.stopId.split("-")[2]
              : null;

          const trainDirectionAtThisStop = directionsDict[trainRoute.routeID]?.[actualStopID]?.[trainDirection];

          // stops are done in reverse order, which is why we can filter as we go instead of
          // checking and then filtering later
          if (time) trainHasValidStops = true;
          else if (trainHasValidStops) return;

          finalTrain.predictions.push({
            stationID: actualStopID,
            stationName: staticStopsData[actualStopID].stopName,
            actualETA: time,
            noETA: !time,
            realTime: !isScheduled,
            platform: platform ? platform : undefined
          });

          if (transitStatusV1.stations[actualStopID]) {
            transitStatusV1.stations[actualStopID].destinations[trainDirectionAtThisStop].trains.push({
              runNumber: runNumber,
              actualETA: time,
              noETA: !time,
              realTime: !isScheduled,
              displayNumber: finalTrain.displayNumber,
              platform: platform ? platform : undefined,
              line: finalTrain.line,
              lineCode: finalTrain.lineCode,
              lineColor: finalTrain.lineColor,
              lineTextColor: finalTrain.lineTextColor,
              destination: headsignsPerVehicleAndStation[runNumber]?.[actualStopID] ?? finalTrain.dest,
              extra: { routeType: trainRoute.routeType }
            });
          }
        });

        finalTrain.predictions = finalTrain.predictions.reverse();
        transitStatusV1.trains[runNumber] = finalTrain;
      });

      Object.keys(transitStatusV1.trains).forEach((train) => {
        const trainData = transitStatusV1.trains[train];

        if (transitStatusV1.lines[trainData.lineCode]) transitStatusV1.lines[trainData.lineCode].hasActiveTrains = true;
      });

      // alerts
      transitStatusV1.alerts = alertsData.entity
        .map((alert) => {
          const lineCode =
            alert.alert.informedEntity.length > 0 ? (alert.alert.informedEntity[0].routeId ?? null) : null;
          const runNumber =
            alert.alert.informedEntity.length > 0 ? (alert.alert.informedEntity[0].trip?.tripId ?? null) : null;
          const stationID =
            alert.alert.informedEntity.length > 0 ? (alert.alert.informedEntity[0].stopId ?? null) : null;

          const additionalRunNumbers = Object.keys(transitStatusV1.trains).filter((trainID) => {
            const train = transitStatusV1.trains[trainID];
            const stopIDs = train.predictions.map((prediction) => prediction.stationID);
            if (lineCode == train.lineCode) return true;
            if (stopIDs.includes(stationID)) return true;
            return false;
          });

          const additionalStationIDs = Object.values(transitStatusV1.stations)
            .filter((station) => {
              const stationLines = Object.values(staticRoutesData)
                .filter((line) => line.routeStations.includes(station.stationID))
                .map((line) => line.routeID);
              const stationTrains = Object.values(station.destinations).flatMap((direction) => direction.trains);

              if (stationLines.includes(lineCode)) return true;
              if (stationTrains.includes(runNumber)) return true;
              return false;
            })
            .map((station) => station.stationID);

          return {
            id: alert.id,
            lineCode,
            runNumber,
            stationID,
            additionalRunNumbers,
            additionalStationIDs,
            title: alert.alert.headerText.translation[0].text,
            message: (alert.alert.descriptionText ?? { translation: [{ text: "" }] }).translation[0].text
              .replaceAll(/<[^>]*>/g, " ")
              .replaceAll("&nbsp;", " ")
              .replaceAll(/\s+/g, " ")
              .trim()
          };
        })
        .filter((alert) => alert);

      console.log(sortedScheduledVehicleNumbers);

      sortedScheduledVehicleNumbers.forEach((runNumber) => {
        const scheduledVehicle = scheduledVehicles[runNumber];

        const routeType = staticRoutesData[scheduledVehicle.lineCode].routeType;
        scheduledVehicle.extra.routeType = routeType;

        const actualRunNumber = trainNumberConversion[routeType]
          ? trainNumberConversion[routeType](runNumber, null)
          : runNumber;

        if (transitStatusV1.trains[runNumber]) return; // train exists
        //if (cancelledTrains[runNumber]) return; // cancelled - TODO handle this better

        if (shouldUseSchedules[routeType] !== true) return;

        if (shouldRemoveLineFromRouteName[routeType])
          scheduledVehicle.line = scheduledVehicle.line.replace(" Line", "");
        if (shouldDisplayTrainNumOnScheduled[routeType]) scheduledVehicle.displayNumber = actualRunNumber;

        const trainDirection = trainNumberToDirectionID[routeType]
          ? trainNumberToDirectionID[routeType](actualRunNumber)
          : 0;

        scheduledVehicle.predictions.forEach((stop) => {
          //adding stations to transitStatusV1 object
          if (!transitStatusV1.stations[stop.stationID]) return; // this is probably a bus or something

          const trainDirectionAtThisStop =
            directionsDict[scheduledVehicle.lineCode]?.[stop.stationID]?.[trainDirection];

          //console.log(runNumber, transitStatusV1.stations[stop.stationID].destinations[trainDirectionAtThisStop] ?? 'NO STATION')
          if (!transitStatusV1.stations[stop.stationID].destinations[trainDirectionAtThisStop]) return; // edge case with stations?

          if (transitStatusV1.stations[stop.stationID].destinations[trainDirectionAtThisStop].trains.length > 12)
            return; // too much!

          transitStatusV1.stations[stop.stationID].destinations[trainDirectionAtThisStop].trains.push({
            runNumber: runNumber,
            actualETA: stop.actualETA,
            noETA: false,
            realTime: false,
            displayNumber: scheduledVehicle.displayNumber,
            cancelled: cancelledTrains[actualRunNumber] ? true : undefined,
            line: scheduledVehicle.line,
            lineCode: scheduledVehicle.lineCode,
            lineColor: scheduledVehicle.lineColor,
            lineTextColor: scheduledVehicle.lineTextColor,
            destination: stop.headsign ?? scheduledVehicle.dest,
            extra: { routeType }
          });
        });

        transitStatusV1.trains[runNumber] = {
          ...scheduledVehicle,
          cancelled: cancelledTrains[runNumber] ? true : undefined
        };
      });

      Object.keys(vehiclePositionsDict).forEach((vehicleID) => {
        //console.log(vehicleID);
        return; // need to look into ids first

        const position = vehiclePositionsDict[vehicleID] ?? { latitude: 0, longitude: 0, bearing: 0 };
        delete vehiclePositionsDict[vehicleID];

        let finalTrain = {
          lat: position.latitude,
          lon: position.longitude,
          heading: position.bearing,
          realTime: false,
          deadMileage: true,
          line: "Dead Mileage",
          lineCode: "DEADMILEAGE",
          lineColor: "111111",
          lineTextColor: "FFFFFF",
          dest: "Nowhere",
          predictions: [],
          type: "train",
          extra: { holidayChristmas: false, cabCar: vehicleID }
        };

        transitStatusV1.trains["DM-" + vehicleID] = finalTrain;
      });

      transitStatusV1.lastUpdated = lastUpdated;
      return transitStatusV1;
    };

    const [busFeed, trainFeed, ferryFeed] = feeds.map((feed) => {
      return processFeed(feed.types, feed.scheduled, feed.name == "buses");
    });

    return { tsBusV1: busFeed, tsV1: trainFeed, tsFerryV1: ferryFeed, lastUpdated: lastUpdated };
  } catch (e) {
    console.log(e);
    return false;
  }
};

exports.update = update;
