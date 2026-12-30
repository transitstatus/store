const protobuf = require("protobufjs");

require("dotenv").config();

const update = async () => {
  const gtfsRealtimeRoot = await protobuf.load("gtfs-rt.proto");
  const FeedMessage = gtfsRealtimeRoot.lookupType("transit_realtime.FeedMessage");

  try {
    const [alertsData] = await Promise.all(
      [`https://storage.googleapis.com/transit-terminal-alerts-bucket-production/rem_montreal.pb`].map((url) =>
        fetch(url).then(async (res) => {
          if (!res.ok) {
            const resText = await res.text();
            console.log(`URL "${url}" invalid: ${resText}`);
            return null;
          }

          const buf = await res.arrayBuffer();
          const decoded = await FeedMessage.decode(new Uint8Array(buf));
          return decoded;
        })
      )
    );

    const [staticStopsData, staticRoutesData, scheduledVehicles] = await Promise.all(
      [
        "https://gtfs.piemadd.com/data/montreal_rem/stops.json",
        "https://gtfs.piemadd.com/data/montreal_rem/routes.json",
        "http://localhost:3000/gtfs_sch_acc/montreal_rem/scheduledVehicles"
      ].map((url) =>
        fetch(url)
          .then((res) => res.json())
          .catch((e) => {
            // likely pgm.sh getting blocked
            //console.log(url);
            console.log(e);
          })
      )
    );

    let transitStatus = { trains: {}, stations: {}, lines: {}, alerts: [] };

    // adding lines
    Object.values(staticRoutesData).forEach((route) => {
      transitStatus.lines[route.routeID] = {
        lineCode: route.routeID,
        lineNameShort: route.routeShortName,
        lineNameLong: route.routeLongName,
        routeColor: route.routeColor,
        routeTextColor: route.routeTextColor,
        stations: route.routeStations,
        hasActiveTrains: true
      };
    });

    // adding parent stations
    Object.values(staticStopsData).forEach((stop) => {
      if (stop.parentStation.length > 0) return; // quai

      transitStatus.stations[stop.stopID] = {
        stationID: stop.stopID,
        stationName: stop.stopName.replace("Station ", ""),
        lat: stop.stopLat,
        lon: stop.stopLon,
        destinations: {}
      };
    });

    // adding platforms (quais) to stations
    Object.values(staticStopsData).forEach((stop) => {
      if (!stop.stopID.includes("QUAI")) return; // not a platform

      const platformNumber = stop.stopID.split("_")[4];

      transitStatus.stations[stop.parentStation].destinations[`Quai ${platformNumber}`] = { trains: [] };
    });

    // alerts
    transitStatus.alerts = alertsData.entity.map((alert) => {
      const lineCode = alert.alert.informedEntity.length > 0 ? (alert.alert.informedEntity[0].routeId ?? null) : null;
      const runNumber =
        alert.alert.informedEntity.length > 0 ? (alert.alert.informedEntity[0].trip?.tripId ?? null) : null;
      const stationID = alert.alert.informedEntity.length > 0 ? (alert.alert.informedEntity[0].stopId ?? null) : null;

      const additionalRunNumbers = Object.keys(transitStatus.trains).filter((trainID) => {
        const train = transitStatus.trains[trainID];
        const stopIDs = train.predictions.map((prediction) => prediction.stationID);
        if (lineCode == train.lineCode) return true;
        if (stopIDs.includes(stationID)) return true;
        return false;
      });

      const additionalStationIDs = Object.values(transitStatus.stations)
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
        message: alert.alert.descriptionText.translation[0].text
          .replaceAll(/<[^>]*>/g, " ")
          .replaceAll("&nbsp;", " ")
          .replaceAll(/\s+/g, " ")
          .trim()
      };
    });

    const lastUpdated = new Date().toISOString();

    transitStatus.lastUpdated = lastUpdated;

    Object.keys(scheduledVehicles)
      .sort((aTrip, bTrip) => {
        return scheduledVehicles[aTrip].predictions[0].actualETA - scheduledVehicles[bTrip].predictions[0].actualETA;
      })
      .forEach((runNumber) => {
        let scheduledVehicle = scheduledVehicles[runNumber];

        scheduledVehicle.predictions = scheduledVehicle.predictions.map((prediction) => {
          return {
            ...prediction,
            stationID: staticStopsData[prediction.stationID]?.parentStation ?? prediction.stationID,
            platform: prediction.stationID.split("_")[4],
            headsign: undefined,
            stationName: (
              staticStopsData[staticStopsData[prediction.stationID]?.parentStation]?.stopName ??
              prediction.stationName
            ).replace("Station ", ""),
            realTime: true,
          };
        });
        scheduledVehicle.dest = scheduledVehicle.predictions.at(-1).stationName;
        scheduledVehicle.line = staticRoutesData[scheduledVehicle.lineCode].routeShortName;
        scheduledVehicle.realTime = true; // sure

        scheduledVehicle.predictions.forEach((stop) => {
          //adding stations to transitStatus object
          if (!transitStatus.stations[stop.stationID]) return;

          const platformNumber = `Quai ${stop.platform}`;

          if (transitStatus.stations[stop.stationID].destinations[platformNumber].trains.length > 12) return; // too much!

          transitStatus.stations[stop.stationID].destinations[platformNumber].trains.push({
            runNumber: runNumber,
            actualETA: stop.actualETA,
            noETA: false,
            realTime: true,
            line: scheduledVehicle.line,
            lineCode: scheduledVehicle.lineCode,
            lineColor: scheduledVehicle.lineColor,
            lineTextColor: scheduledVehicle.lineTextColor,
            destination: scheduledVehicle.dest,
            extra: {}
          });
        });

        // removing platform numbers
        scheduledVehicle.predictions = scheduledVehicle.predictions.map((prediction) => {
          return {
            ...prediction,
            platform: undefined,
          };
        });

        transitStatus.trains[runNumber] = scheduledVehicle;
      });

    return { transitStatus, lastUpdated: lastUpdated };
  } catch (e) {
    console.log(e);
    return false;
  }
};

exports.update = update;
