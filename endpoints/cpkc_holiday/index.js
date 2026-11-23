const fs = require("fs");
//const fetch = require("node-fetch");
const moment = require("moment-timezone");
const stationsData = require("./stops.json");

const timeZoneOffsets = { AST: "-04:00", EST: "-05:00", CST: "-06:00", CT: "-06:00", MST: "-07:00", PST: "-08:00" };

const timeZoneNames = {
  AST: "America/Halifax",
  EST: "America/New_York",
  CST: "America/Chicago",
  CT: "America/Chicago",
  CDT: "America/Toronto",
  MDT: "America/Edmonton",
  MST: "America/Boise",
  PST: "America/Los_Angeles",
  PDT: "America/Vancouver"
};

const timeZoneOffsetsNumerical = { AST: -240, EST: -300, CST: -360, CT: -360, MST: -420, PST: -480 };

const parseStopTimes = (stopProperties) => {
  const arrivalTime = new Date(stopProperties.ArrivalTimeUTC);
  const arrivalTimeDate = moment(arrivalTime).tz(timeZoneNames[stopProperties.TimeZone]).format().split("T")[0];
  const arrivalTimeNumber = arrivalTime.valueOf();

  const eventStartTime = new Date(
    `${arrivalTimeDate}T${stopProperties.EventStartTime}${timeZoneOffsets[stopProperties.TimeZone]}`
  ).valueOf();
  const eventEndTime = new Date(
    `${arrivalTimeDate}T${stopProperties.EventEndTime}${timeZoneOffsets[stopProperties.TimeZone]}`
  ).valueOf();
  const leaveTime = new Date(
    `${arrivalTimeDate}T${stopProperties.LeaveTime}${timeZoneOffsets[stopProperties.TimeZone]}`
  ).valueOf();

  const res = {
    arrivalTime: !isNaN(arrivalTimeNumber) ? arrivalTimeNumber : null,
    eventStartTime: !isNaN(eventStartTime) ? eventStartTime : null,
    eventEndTime: !isNaN(eventEndTime) ? eventEndTime : null,
    leaveTime: !isNaN(leaveTime) ? leaveTime : null,
    hasAnyValidValues: false
  };

  if (res.arrivalTime || res.eventStartTime || res.eventEndTime || res.leaveTime) res.hasAnyValidValues = true;

  return res;
};

const engineMeta = {
  4: { country: "CA", countryFull: "United States", locoNum: "2249", loco: "CP2249" },
  14: { country: "US", countryFull: "Canada", locoNum: "2246", loco: "CP2246" }
};

const longToShortCountry = { "United States": "US", Canada: "CA" };

const recursivelyRetryFetch = async (i = 0) => {
  if (i == 0) return false;

  const defaultCreds = {
    //credentials: "omit",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
      Accept: "*/*",
      //Contact: "Please let me just make you a better tracker than this esri monstrosity. Also why are you using image tiles for the train route when vector will save you a fair bit of egress?",
      "Accept-Language": "en-US,en;q=0.9",
      "Sec-GPC": "1",
      "Sec-Fetch-Dest": "empty",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Site": "same-origin",
      Pragma: "no-cache",
      "Cache-Control": "no-cache"
    },
    referrer: "https://gis.cpkcr.com/holidaytrain/",
    method: "GET",
    mode: "cors"
  };

  const reqForSomeJSONThatMightBeNeeded = await fetch(
    "https://gis.cpkcr.com/arcgisportal/sharing/rest/content/items/82dc5bed1d91456ca4088b061fe0386b/data?f=json",
    defaultCreds
  );

  const reqForCookiesOptions = await fetch(
    "https://gis.cpkcr.com/arcgisportal/sharing/servers/18da95b56c534c2298c4f3de823701b5/rest/services/HolidayTrain/CPKC_Holiday_Train_Tracker/MapServer/0?f=json",
    defaultCreds
  );

  const reqForCookiesNum = await fetch(
    "https://gis.cpkcr.com/arcgisportal/sharing/servers/18da95b56c534c2298c4f3de823701b5/rest/services/HolidayTrain/CPKC_Holiday_Train_Tracker/MapServer/0/query?f=json&returnIdsOnly=true&returnCountOnly=true&cacheHint=true&orderByFields=&outSR=102100&returnGeometry=false&spatialRel=esriSpatialRelIntersects&where=LightsOff%20%3D%20%27No%27",
    defaultCreds
  );

  const rawTrains = await fetch(
    "https://gis.cpkcr.com/arcgisportal/sharing/servers/18da95b56c534c2298c4f3de823701b5/rest/services/HolidayTrain/CPKC_Holiday_Train_Tracker/MapServer/0/query?f=json&where=1%3D1&outFields=*&resultOffset=0",
    defaultCreds
  );

  if (!rawTrains.ok) {
    await new Promise((r) => setTimeout(r, 1000));
    return recursivelyRetryFetch(i - 1);
  } else {
    const trainData = await rawTrains.json();
    return trainData;
  }
};

const update = async () => {
  try {
    const now = new Date();
    const nowNumber = now.valueOf();

    //const trainData = await recursivelyRetryFetch(5);
    //const trainData = { "type": "FeatureCollection", "features": [{ "type": "Feature", "id": 4, "geometry": { "type": "Point", "coordinates": [-70.98922999994089, 45.62174999984324] }, "properties": { "OBJECTID": 4, "RunToCountry": "CA", "last_event_tms": "1:19PM EST", "last_event_trstn_nm": "NANTES", "lat_nbr": 45.62175, "lngtd_nbr": -70.98923, "train_dir": "W", "lead_loco": "CP2249" } }, { "type": "Feature", "id": 14, "geometry": { "type": "Point", "coordinates": [-79.90167999975664, 43.25232300018597] }, "properties": { "OBJECTID": 14, "RunToCountry": "US", "last_event_tms": "1:19PM EST", "last_event_trstn_nm": "", "lat_nbr": 43.252323, "lngtd_nbr": -79.90168, "train_dir": "", "lead_loco": "CP2246" } }] }
    /*
    const trainData = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: 4,
          geometry: { type: "Point", coordinates: [-70.24974000036057, 45.62431700003747] },
          properties: { OBJECTID: 4, RunToCountry: "CA", LightsOff: "Yes" }
        },
        {
          type: "Feature",
          id: 14,
          geometry: { type: "Point", coordinates: [-84.40431000038082, 41.67708999968241] },
          properties: { OBJECTID: 14, RunToCountry: "US", LightsOff: "No" }
        }
      ]
    };
    */

    //fs.writeFileSync("./test.json", JSON.stringify(trainData, null, 2));

    if (!trainData) return false;

    let engineNumbers = {};

    let transitStatusObject = {
      lastUpdated: now.toISOString(),
      trains: {},
      stations: {},
      lines: {
        US: {
          lineCode: "US",
          lineNameShort: "US",
          lineNameLong: "US",
          routeColor: "267300",
          routeTextColor: "ffffff",
          stations: [],
          hasActiveTrains: true
        },
        CA: {
          lineCode: "CA",
          lineNameShort: "CA",
          lineNameLong: "Canada",
          routeColor: "a80000",
          routeTextColor: "ffffff",
          stations: [],
          hasActiveTrains: true
        }
      },
      shitsFucked: { shitIsFucked: false, message: "" },
      amtrakerStops: {}
    };

    (trainData.features ?? []).forEach((feature) => {
      const thisEngineMeta = engineMeta[feature?.properties?.OBJECTID];

      engineNumbers[feature.properties.RunToCountry] = thisEngineMeta.locoNum;

      transitStatusObject.trains[thisEngineMeta.locoNum] = {
        lat: Number(feature.geometry.coordinates[1]),
        lon: Number(feature.geometry.coordinates[0]),
        heading: 0,
        realTime: true,
        deadMileage: feature.properties?.LightsOff == "Yes",
        line: transitStatusObject.lines[feature.properties.RunToCountry].lineNameLong,
        lineCode: feature.properties.RunToCountry,
        lineColor: transitStatusObject.lines[feature.properties.RunToCountry].routeColor,
        lineTextColor: transitStatusObject.lines[feature.properties.RunToCountry].routeTextColor,
        dest: "Christmas",
        predictions: [],
        hiddenPredictions: [],
        type: "train",
        extra: { holidayChristmas: true }
      };
    });

    stationsData.features.forEach((feature) => {
      if (!feature.properties.ArrivalTimeUTC) return; // stop is not real
      if (feature.properties.PerformanceStop != "Y") return; // stop shouldnt be shown

      const parsedTimes = parseStopTimes(feature.properties);

      const showArrivalTime = parsedTimes.arrivalTime && nowNumber < parsedTimes.arrivalTime;
      //const showEventStartTime = parsedTimes.eventStartTime && nowNumber < parsedTimes.eventStartTime;
      //const showEventEndTime = parsedTimes.eventEndTime && nowNumber < parsedTimes.eventEndTime;
      const showDepartureTime = parsedTimes.leaveTime && nowNumber < parsedTimes.leaveTime;

      // creating stop
      if (
        (parsedTimes.arrivalTime || parsedTimes.leaveTime) &&
        !transitStatusObject.stations[feature.properties.OBJECTID]
      ) {
        transitStatusObject.stations[feature.properties.OBJECTID] = {
          stationID: feature.properties.OBJECTID,
          stationName: feature.properties.StopName,
          lat: Number(feature.geometry.coordinates[1]),
          lon: Number(feature.geometry.coordinates[0]),
          destinations: { Train: { trains: [] } }
        };
      }

      // adding stop to line
      transitStatusObject.lines[longToShortCountry[feature.properties.TrainRoute]].stations.push(
        feature.properties.OBJECTID
      );

      const timeToUse =
        parsedTimes.arrivalTime && nowNumber < parsedTimes.arrivalTime
          ? parsedTimes.arrivalTime
          : parsedTimes.leaveTime;

      if (parsedTimes.arrivalTime || parsedTimes.leaveTime) {
        const prediction = {
          stationID: feature.properties.OBJECTID,
          stationName: feature.properties.StopName,
          actualETA: timeToUse,
          rawETA: parsedTimes.arrivalTime ?? parsedTimes.leaveTime,
          arr: parsedTimes.arrivalTime,
          dep: parsedTimes.leaveTime,
          evSta: parsedTimes.eventStartTime,
          evEnd: parsedTimes.eventEndTime,
          tz: timeZoneNames[feature.properties.TimeZone],
          noETA: false,
          realTime: true
        };

        transitStatusObject.trains[engineNumbers[longToShortCountry[feature.properties.TrainRoute]]].predictions.push(
          prediction
        );

        transitStatusObject.stations[feature.properties.OBJECTID].destinations.Train.trains.push({
          runNumber: engineNumbers[longToShortCountry[feature.properties.TrainRoute]],
          actualETA: timeToUse,
          arr: parsedTimes.arrivalTime,
          dep: parsedTimes.leaveTime,
          evSta: parsedTimes.eventStartTime,
          evEnd: parsedTimes.eventEndTime,
          noETA: false,
          realTime: true,
          line: transitStatusObject.lines[longToShortCountry[feature.properties.TrainRoute]].lineNameLong,
          lineCode: longToShortCountry[feature.properties.TrainRoute],
          lineColor: transitStatusObject.lines[longToShortCountry[feature.properties.TrainRoute]].routeColor,
          lineTextColor: transitStatusObject.lines[longToShortCountry[feature.properties.TrainRoute]].routeTextColor,
          destination: "Christmas",
          extra: { holidayChristmas: true }
        });
      }
    });

    // sorting ETAs
    Object.keys(transitStatusObject.trains).forEach((trainKey) => {
      transitStatusObject.trains[trainKey].predictions = transitStatusObject.trains[trainKey].predictions.sort(
        (a, b) => a.rawETA - b.rawETA
      );
    });

    return transitStatusObject;
  } catch (e) {
    console.log("Error updating CPKC holiday:", e);
    return false;
    return {
      lastUpdated: 0,
      trains: {},
      stations: {},
      lines: {},
      shitsFucked: { shitIsFucked: true, message: "There was an error fetching data from CPKC. This is us, not you." }
    };
  }
};

exports.update = update;
