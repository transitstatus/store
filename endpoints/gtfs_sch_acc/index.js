const protobuf = require("protobufjs");

const updateFeed = async (feed, staticFeed, maxMinutes, pastMinutes) => {
  //if (feed != 'metra') return false;
  if (feed == "mbta_bus") return { scheduledVehicles: {} };

  try {
    const nowDate = new Date();
    const todaysDate = new Date(new Date(nowDate).toISOString().split("T")[0] + "T00:00:00.000Z");
    const yesterdaysDate = new Date(todaysDate.valueOf() - 1000 * 60 * 60 * 24);
    const tomorrowsDate = new Date(todaysDate.valueOf() + 1000 * 60 * 60 * 24);

    const root = await protobuf.load("schedules.proto");
    const ScheduleMessage = root.lookupType("gobbler.ScheduleMessage");

    const [staticStopsData, staticRoutesData, staticMetaData] = await Promise.all(
      [
        `https://gtfs.piemadd.com/data/${staticFeed}/stops.json`,
        `https://gtfs.piemadd.com/data/${staticFeed}/routes.json`,
        `https://gobblerstatic.transitstat.us/schedules/${feed}/metadata.json`
      ].map((url) =>
        fetch(url).then((res) => {
          if (!res.ok) console.log(`gtfs_sch_acc fetch error ${url}`);

          return res.json();
        })
      )
    );

    const [todaysStopData, yesterdaysStopData, tomorrowsStopData] = await Promise.all(
      [
        `https://gobblerstatic.transitstat.us/schedules/${feed}/${todaysDate.toISOString().split("T")[0]}.pbf`,
        `https://gobblerstatic.transitstat.us/schedules/${feed}/${yesterdaysDate.toISOString().split("T")[0]}.pbf`,
        `https://gobblerstatic.transitstat.us/schedules/${feed}/${tomorrowsDate.toISOString().split("T")[0]}.pbf`
      ].map((url) =>
        fetch(url)
          .then((res) => res.arrayBuffer())
          .then((arrayBuffer) => ScheduleMessage.decode(new Uint8Array(arrayBuffer)))
      )
    );

    let stoppingPatternTimes = {};
    staticMetaData.stoppingPatterns.forEach((pattern, patternIndex) => {
      let totalTime = 0;
      for (let i = 1; i < pattern.length; i++) totalTime += staticMetaData.stopTimes[`${pattern[i - 1]}_${pattern[i]}`];
      stoppingPatternTimes[patternIndex] = totalTime;
    });

    const dateStringFormatter = new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      timeZone: staticMetaData.agencyTZ ?? "America/Chicago"
    });

    let scheduledVehicles = {};

    const fillInScheduleData = (dateSchedule, now, todayStart) => {
      let individualTrains = {};

      const todayStartNumber = todayStart.valueOf();
      const nowNumber = now.valueOf();

      (dateSchedule.toJSON().stopMessage ?? []).forEach((stop) => {
        const stopData = staticStopsData[stop.stopId];

        let currentTimeDiff = todayStartNumber;
        let runNumber = null;
        let headsign = null;
        let route = null;

        (stop.trainMessage ?? []).forEach((train) => {
          currentTimeDiff += train.timeDiff * 1000;
          if ("runNumber" in train) runNumber = train.runNumber;
          if ("headsignId" in train) headsign = staticMetaData.headsigns[train.headsignId];
          if ("routeId" in train) route = staticRoutesData[staticMetaData.routes[train.routeId]];

          if (!individualTrains[runNumber])
            individualTrains[runNumber] = {
              lat: 0,
              lon: 0,
              heading: 0,
              realTime: false,
              deadMileage: true,
              line: route.routeLongName,
              lineCode: route.routeID,
              lineColor: route.routeColor,
              lineTextColor: route.routeTextColor,
              dest: headsign,
              predictions: [],
              type: "train",
              extra: {
                startDate: new Date(currentTimeDiff).toISOString().split("T")[0].replaceAll("-", ""),
                runNumDate: `${runNumber}-${dateStringFormatter.format(new Date(currentTimeDiff))}`
              }
            };

          individualTrains[runNumber].predictions.push({
            stationID: stop.stopId,
            stationName: stopData.stopName,
            actualETA: currentTimeDiff,
            noETA: false,
            realTime: false,
            headsign,
          });
        });
      });

      Object.keys(individualTrains).forEach((runNumber) => {
        individualTrains[runNumber].predictions = individualTrains[runNumber].predictions.sort(
          (a, b) => a.actualETA - b.actualETA
        );

        const firstStop = individualTrains[runNumber].predictions[0];
        const lastStop = individualTrains[runNumber].predictions[individualTrains[runNumber].predictions.length - 1];

        if (
          nowNumber < lastStop.actualETA + 1000 * 60 * pastMinutes &&
          nowNumber + 1000 * 60 * maxMinutes >= firstStop.actualETA &&
          !scheduledVehicles[runNumber]
        ) {
          scheduledVehicles[runNumber] = individualTrains[runNumber];
        }
      });
    };

    fillInScheduleData(yesterdaysStopData, nowDate, yesterdaysDate);
    fillInScheduleData(todaysStopData, nowDate, todaysDate);
    fillInScheduleData(tomorrowsStopData, nowDate, tomorrowsDate);

    return { scheduledVehicles };
  } catch (e) {
    console.log(e);
    console.log(feed);
    return { scheduledVehicles: {} };
  }
};

const updateFeedInd = async (feedKey, staticFeedKey, maxMinutes = 1440, pastMinutes = 15) => {
  console.time(`GTFS schedules for ${feedKey}`);
  const feedData = await updateFeed(feedKey, staticFeedKey, maxMinutes, pastMinutes);
  console.timeEnd(`GTFS schedules for ${feedKey}`);

  return feedData;
};

exports.update = updateFeedInd;
