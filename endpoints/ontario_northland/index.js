const GtfsRealtimeBindings = require("gtfs-realtime-bindings");

// my GTFS parsing only stores the departure time of each time. even though we only show that time on TS, we want an arrival time for potential future use.
// thankfully, it seems that at each station, this time difference is static (which makes sense) so to get the arrival time, we can just subtract a set
// number of seconds from our parsed departure time.
const diffBetweenArrivalAndDeparture = {
  even_south: {
    192: 0,
    242: 600,
    487: 0,
    486: 0,
    485: 0,
    484: 0,
    488: 0,
    205: 600,
    482: 0,
    481: 0,
    480: 0,
    479: 0,
    478: 0,
    477: 0,
    476: 0,
    489: 0
  },
  odd_north: {
    489: 0,
    476: 0,
    477: 0,
    478: 0,
    479: 0,
    480: 0,
    481: 0,
    482: 0,
    205: 600,
    488: 0,
    484: 0,
    485: 0,
    486: 0,
    487: 0,
    242: 600,
    192: 0
  }
};

const updateFeed = async () => {
  const nowDate = new Date();

  let finalOntarioNorthlandV1 = {
    trains: {},
    stations: {},
    lines: {},
    lastUpdated: nowDate.toISOString(),
    shitsFucked: { shitIsFucked: false, message: "" }
  };

  try {
    let fetchedData = {};
    const urlsToFetch = {
      ontarioNorthlandTimes: "https://ontarionorthland.tmix.se/gtfs-realtime/tripupdates.pb",
      ontarioNorthlandPositions: "https://ontarionorthland.tmix.se/gtfs-realtime/vehicleupdates.pb",
      ontarioNorthlandAlerts: "https://ontarionorthland.tmix.se/gtfs-realtime/alerts.pb",
      ontarioNorthlandStops: "https://gtfs.piemadd.com/data/ontario_northland/stops.json",
      ontarioNorthlandRoutes: "https://gtfs.piemadd.com/data/ontario_northland/routes.json",
      scheduledVehicles: "http://localhost:3000/gtfs_sch_acc/ontario_northland/scheduledVehicles"
    };
    const processRequests = {
      ontarioNorthlandTimes: (r) =>
        r.arrayBuffer().then((buf) => GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(buf))),
      ontarioNorthlandPositions: (r) =>
        r.arrayBuffer().then((buf) => GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(buf))),
      ontarioNorthlandAlerts: (r) =>
        r.arrayBuffer().then((buf) => GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(buf))),
      ontarioNorthlandStops: (r) => r.json(),
      ontarioNorthlandRoutes: (r) => r.json(),
      scheduledVehicles: (r) => r.json()
    };

    // fetching all of our data asyncronously
    const fetchedDataRes = await Promise.all(
      Object.keys(urlsToFetch).map((key) => fetch(urlsToFetch[key] + `?currentTime=${Date.now()}`))
    );

    //processing our data bit less asyncronously
    const urlKeys = Object.keys(processRequests);
    for (let i = 0; i < urlKeys.length; i++) {
      const key = urlKeys[i];
      const processed = await processRequests[key](fetchedDataRes[i]);
      fetchedData[key] = processed;
    }

    //filling out the stop data with our GTFS
    Object.values(fetchedData.ontarioNorthlandStops).forEach((stop) => {
      finalOntarioNorthlandV1.stations[stop.stopID] = {
        stationID: stop.stopID,
        stationName: stop.stopName,
        destinations: { Northbound: { trains: [] }, Southbound: { trains: [] } },
        lat: stop.stopLat,
        lon: stop.stopLon,
        tz: stop.stopTZ
      };
    });

    //filling out the route data with our GTFS
    Object.values(fetchedData.ontarioNorthlandRoutes).forEach((route) => {
      finalOntarioNorthlandV1.lines[route.routeID] = {
        lineCode: route.routeID,
        lineNameShort: route.routeShortName,
        lineNameLong: route.routeLongName.includes('Northlander') ? 'Northlander' : route.routeLongName,
        routeColor: route.routeColor,
        routeTextColor: route.routeTextColor,
        stations: route.routeStations,
        hasActiveTrains: false
      };
    });

    //storing vehicle positions
    let vehiclePositions = {};
    fetchedData.ontarioNorthlandPositions.entity.forEach((position) => {
      if (position.vehicle.trip) {
        vehiclePositions[position.vehicle.trip.tripId] = position.vehicle.toJSON();
      } else {
        vehiclePositions[position.vehicle.vehicle.label.slice(-4)] = position.vehicle.toJSON();
      }
    });

    //vehicle times
    fetchedData.ontarioNorthlandTimes.entity.forEach((trip) => {
      const runNumber = trip.tripUpdate.trip.tripId.split(":")[0];

      const route = fetchedData.ontarioNorthlandRoutes[trip.tripUpdate.trip.routeId];
      const direction = parseInt(runNumber) % 2 == 0 ? "Southbound" : "Northbound";
      const destination =
        fetchedData.ontarioNorthlandStops[trip.tripUpdate.stopTimeUpdate.slice(-1)[0].stopId].stopName;
      const position = vehiclePositions[trip.id] ?? {
        position: { latitude: 0, longitude: 0, bearing: 0 },
        vehicle: { id: null, label: null },
        fake: true
      };

      //doing some magic to make up for a not found position
      if (position.fake) {
        const upcomingStops = trip.tripUpdate.stopTimeUpdate.filter((stopTime) => {
          if (!stopTime.departure && !stopTime.arrival) return false;
          return (stopTime.departure ?? stopTime.arrival).time.toNumber() > nowDate.valueOf() / 1000;
        });
        const upcomingStopID = (upcomingStops.length > 0 ? upcomingStops[0] : trip.tripUpdate.stopTimeUpdate[0]).stopId;
        const upcomingStop = fetchedData.ontarioNorthlandStops[upcomingStopID];

        position.latitude = upcomingStop.stopLat;
        position.longitude = upcomingStop.stopLon;
        position.bearing = 0;
      }

      finalOntarioNorthlandV1.lines[route.routeID].hasActiveTrains = true;

      finalOntarioNorthlandV1.trains[runNumber] = {
        line: route.routeLongName.includes('Northlander') ? 'Northlander' : route.routeLongName,
        lineCode: route.routeID,
        lineColor: route.routeColor,
        lineTextColor: route.routeTextColor,
        dest: destination,
        predictions: trip.tripUpdate.stopTimeUpdate.map((stopTime) => {
          const timeToUseArrival = stopTime.arrival ?? stopTime.departure;
          const timeToUseDeparture = stopTime.departure ?? stopTime.arrival;

          finalOntarioNorthlandV1.stations[stopTime.stopId].destinations[direction].trains.push({
            runNumber,
            actualETA: timeToUseDeparture ? timeToUseDeparture.time.toNumber() * 1000 : null,
            arr: timeToUseArrival ? timeToUseArrival.time.toNumber() * 1000 : null,
            dep: timeToUseDeparture ? timeToUseDeparture.time.toNumber() * 1000 : null,
            arrDelay: timeToUseArrival ? (stopTime.arrival ?? stopTime.departure).delay * 1000 : null,
            depDelay: timeToUseDeparture ? (stopTime.departure ?? stopTime.arrival).delay * 1000 : null,
            noETA: !timeToUseDeparture,
            realTime: true,
            line: route.routeLongName.includes('Northlander') ? 'Northlander' : route.routeLongName,
            lineCode: route.routeID,
            lineColor: route.routeColor,
            lineTextColor: route.routeTextColor,
            destination: destination
          });

          return {
            stationID: stopTime.stopId,
            stationName: fetchedData.ontarioNorthlandStops[stopTime.stopId].stopName,
            actualETA: timeToUseDeparture ? timeToUseDeparture.time.toNumber() * 1000 : null,
            arr: timeToUseArrival ? timeToUseArrival.time.toNumber() * 1000 : null,
            dep: timeToUseDeparture ? timeToUseDeparture.time.toNumber() * 1000 : null,
            arrDelay: timeToUseArrival ? (stopTime.arrival ?? stopTime.departure).delay * 1000 : null,
            depDelay: timeToUseDeparture ? (stopTime.departure ?? stopTime.arrival).delay * 1000 : null,
            noETA: !timeToUseDeparture,
            realTime: true,
            tz: fetchedData.ontarioNorthlandStops[stopTime.stopId].stopTZ
          };
        }),
        type: "train",
        lat: position.latitude,
        lon: position.longitude,
        heading: position.bearing,
        realTime: true,
        deadMileage: false
      };
    });

    Object.keys(fetchedData.scheduledVehicles)
      .sort((aTrip, bTrip) => {
        return (
          fetchedData.scheduledVehicles[aTrip].predictions[0].actualETA -
          fetchedData.scheduledVehicles[bTrip].predictions[0].actualETA
        );
      })
      .forEach((runNumber) => {
        const scheduledVehicle = fetchedData.scheduledVehicles[runNumber];
        const actualRunNumber = runNumber.split(':')[0];

        if (scheduledVehicle.line.includes('Northlander')) scheduledVehicle.line = 'Northlander';

        if (finalOntarioNorthlandV1.trains[actualRunNumber]) return; // train exists

        finalOntarioNorthlandV1.trains[actualRunNumber] = scheduledVehicle;

        const trainDirection = parseInt(actualRunNumber) % 2 == 0 ? "Southbound" : "Northbound";

        scheduledVehicle.predictions.forEach((stop) => {
          //adding stations to transitStatus object
          if (!finalOntarioNorthlandV1.stations[stop.stationID]) return; // shouldnt happen

          if (finalOntarioNorthlandV1.stations[stop.stationID].destinations[trainDirection].trains.length > 12) return; // too much!

          finalOntarioNorthlandV1.stations[stop.stationID].destinations[trainDirection].trains.push({
            runNumber: actualRunNumber,
            actualETA: stop.actualETA,
            platform: stop.platform,
            noETA: false,
            realTime: false,
            line: scheduledVehicle.line,
            lineCode: scheduledVehicle.lineCode,
            lineColor: scheduledVehicle.lineColor,
            lineTextColor: scheduledVehicle.lineTextColor,
            destination: scheduledVehicle.dest,
            extra: {}
          });
        });
      });

    return { v1: finalOntarioNorthlandV1, scheduledVehicles: fetchedData.scheduledVehicles };
  } catch (e) {
    console.log(e);
    finalOntarioNorthlandV1.shitsFucked.shitIsFucked = true;
    finalOntarioNorthlandV1.shitsFucked.message =
      "There was an error fetching from Ontario Northland's API, please try again later.";
    return { v1: finalOntarioNorthlandV1 };
  }
};

exports.update = updateFeed;
