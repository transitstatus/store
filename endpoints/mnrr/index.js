const protobuf = require("protobufjs");

require("dotenv").config();

const scheduleRelationshipEnums = {
  0: "SCHEDULED",
  2: "UNSCHEDULED",
  3: "CANCELED",
  4: "REPLACEMENT",
  5: "DUPLICATED",
  6: "NEW",
  7: "DELETED"
};

// checks to see if there is a shared element in either of the arrays
const crossCheckTwoArrays = (array1, array2) => {
  return array1.some((element) => array2.includes(element));
};

const getTzOffset = () => {
  const tzOffsets = ["-05:00", "-04:00"];
  const now = new Date();
  const nowYear = now.getFullYear();
  let dst_start = new Date(nowYear, 2, 14);
  let dst_end = new Date(nowYear, 10, 7);
  dst_start.setDate(14 - dst_start.getDay()); // adjust date to 2nd Sunday
  dst_end.setDate(7 - dst_end.getDay()); // adjust date to the 1st Sunday
  const isDST = Number(now >= dst_start && now < dst_end);
  return tzOffsets[isDST];
};

const startTimeAndDateToDate = (startDate, startTime, timeZone) => {
  return new Date(
    `${startDate.substring(0, 4)}-${startDate.substring(4, 6)}-${startDate.substring(6, 8)}T${startTime}${timeZone}`
  );
};

const update = async () => {
  const gtfsRealtimeRoot = await protobuf.load("gtfs-realtime-MTARR.proto");
  const FeedMessage = gtfsRealtimeRoot.lookupType("transit_realtime.FeedMessage");

  const lastUpdatedDate = new Date();
  const lastUpdatedUnix = lastUpdatedDate.valueOf();
  const lastUpdated = lastUpdatedDate.toISOString();
  const tzOffset = getTzOffset();

  let cancelledTrains = {};

  const radarToAmtrakCode = {
    "0HM": "CRT",
    "0PO": "POU",
    "0YK": "YNY",
    "2BP": "BRP",
    "2NH": "NHV",
    "2NR": "NRO",
    "2SM": "STM",
    "2SS": "STS",
    NYK: "NYP"
  };

  const radarToGTFSCode = {
    "5AN": 168,
    "1AT": 99,
    "0AR": 24,
    "0BC": 46,
    "5BF": 170,
    "1BH": 85,
    "4BE": 164,
    "1BG": 57,
    "4BV": 162,
    "0BK": 44,
    "1BW": 91,
    "2BP": 140,
    "1BX": 65,
    "4CA": 161,
    "1CQ": 83,
    "0CS": 43,
    "0CT": 37,
    "2CC": 118,
    "1CW": 68,
    "1CF": 90,
    "0HM": 33,
    "4DN": 165,
    "2DA": 128,
    "5DB": 167,
    "0DF": 23,
    "1DO": 101,
    "2EN": 133,
    "2FF": 138,
    "2FM": 188,
    "1FW": 64,
    "1FO": 56,
    "0GA": 42,
    "3GB": 153,
    "0GD": 19,
    "1GO": 88,
    "0NY": 1,
    "2GF": 136,
    "2GN": 116,
    "0GY": 20,
    "1WI": 100,
    "0HL": 4,
    "2HS": 112,
    "1HA": 72,
    "0HS": 22,
    "1HN": 80,
    "0IV": 25,
    "1KA": 86,
    "2LA": 110,
    "0LU": 17,
    "2MA": 111,
    "0MN": 40,
    "0MB": 11,
    "1ML": 54,
    "4M7": 158,
    "2MI": 145,
    "0MH": 9,
    "1MK": 84,
    "1MP": 79,
    "2ME": 105,
    "1MW": 62,
    "5NG": 171,
    "3NC": 157,
    "0NM": 49,
    "2NH": 149,
    "2SS": 151,
    "2NR": 108,
    "2NO": 127,
    "1NW": 76,
    "2OG": 121,
    "0OS": 31,
    "1PA": 97,
    "1PW": 98,
    "0PE": 39,
    "2PH": 106,
    "0PM": 29,
    "1PV": 81,
    "2PC": 115,
    "0PO": 51,
    "1PY": 89,
    "4RD": 163,
    "0RV": 16,
    "2RS": 120,
    "2RO": 129,
    "2RY": 114,
    "0SB": 30,
    "1SC": 71,
    "5SY": 169,
    "2SN": 131,
    "1BR": 94,
    "2SP": 137,
    "3SD": 154,
    "0DV": 14,
    "2SM": 124,
    "2SR": 143,
    "3TH": 155,
    "0TT": 27,
    "1TM": 176,
    "1TR": 55,
    "1TK": 66,
    "0UH": 10,
    "1VA": 78,
    "1WF": 61,
    "1WA": 177,
    "5WB": 172,
    "2WH": 190,
    "2WP": 134,
    "1WP": 74,
    "1WG": 58,
    "4WI": 160,
    "1WN": 59,
    "0YS": 622,
    "0YK": 18
  };

  let amtrakPlatforms = { BRP: {}, CRT: {}, NHV: {}, NRO: {}, NYP: {}, POU: {}, STM: {}, STS: {}, YNY: {} };
  let mnrPlatforms = {
    1: {},
    4: {},
    9: {},
    10: {},
    11: {},
    14: {},
    16: {},
    17: {},
    18: {},
    19: {},
    20: {},
    22: {},
    23: {},
    24: {},
    25: {},
    27: {},
    29: {},
    30: {},
    31: {},
    33: {},
    37: {},
    39: {},
    40: {},
    42: {},
    43: {},
    44: {},
    46: {},
    49: {},
    51: {},
    54: {},
    55: {},
    56: {},
    57: {},
    58: {},
    59: {},
    61: {},
    62: {},
    64: {},
    65: {},
    66: {},
    68: {},
    71: {},
    72: {},
    74: {},
    76: {},
    78: {},
    79: {},
    80: {},
    81: {},
    83: {},
    84: {},
    85: {},
    86: {},
    88: {},
    89: {},
    90: {},
    91: {},
    94: {},
    97: {},
    98: {},
    99: {},
    100: {},
    101: {},
    105: {},
    106: {},
    108: {},
    110: {},
    111: {},
    112: {},
    114: {},
    115: {},
    116: {},
    118: {},
    120: {},
    121: {},
    124: {},
    127: {},
    128: {},
    129: {},
    131: {},
    133: {},
    134: {},
    136: {},
    137: {},
    138: {},
    140: {},
    143: {},
    145: {},
    149: {},
    151: {},
    153: {},
    154: {},
    155: {},
    157: {},
    158: {},
    160: {},
    161: {},
    162: {},
    163: {},
    164: {},
    165: {},
    167: {},
    168: {},
    169: {},
    170: {},
    171: {},
    172: {},
    176: {},
    177: {},
    188: {},
    190: {},
    622: {}
  };

  try {
    const [tripUpdatesData, alertsData] = await Promise.all(
      [
        `https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/mnr%2Fgtfs-mnr`,
        `https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fmnr-alerts`
      ].map((url) =>
        fetch(url)
          .then((res) => res.arrayBuffer())
          .then((arrayBuffer) => FeedMessage.decode(new Uint8Array(arrayBuffer)))
      )
    );

    const [staticStopsData, staticRoutesData, scheduledVehicles, holidayVehicles] = await Promise.all(
      [
        "https://gtfs.piemadd.com/data/mnrr/stops.json",
        "https://gtfs.piemadd.com/data/mnrr/routes.json",
        "http://localhost:3000/gtfs_sch_acc/mnrr/scheduledVehicles",
        `https://gks.pgm.sh/api/v1/mnrr_christmas_sets?t=${Date.now()}`
      ].map((url) => fetch(url).then((res) => res.json()))
    );

    let trainConsists = {};

    const secretRadarData = await fetch(
      "https://backend-unified.mylirr.org/locations?geometry=TRACK_TURF&railroad=MNR",
      {
        credentials: "omit",
        headers: {
          Accept: "application/json, text/plain, */*",
          "Accept-Language": "en-US,en;q=0.5",
          "Accept-Version": "3.0"
        }
      }
    ).then((res) => res.json());

    secretRadarData.forEach((train) => {
      if (train.details?.headsign?.includes("AMTRAK")) {
        train.details.stops.forEach((stop) => {
          if (!radarToAmtrakCode[stop.code]) return; // no code, this really shouldnt happen
          if (!amtrakPlatforms[radarToAmtrakCode[stop.code]]) amtrakPlatforms[radarToAmtrakCode[stop.code]] = {}; // this also shouldnt happen

          amtrakPlatforms[radarToAmtrakCode[stop.code]][train.train_num] = stop.sign_track ?? "";
        });
      } else {
        train?.details?.stops?.forEach((stop) => {
          if (radarToGTFSCode[stop.code]) {
            mnrPlatforms[radarToGTFSCode[stop.code]][train.train_num] = stop.sign_track;
          }
        });
      }

      trainConsists[train.train_num] = train.consist.cars;
    });

    const holidayVehiclesArray = holidayVehicles.error ? [] : holidayVehicles.response.object;

    let transitStatus = {
      trains: {},
      stations: {
        99999: {
          stationID: "99999",
          stationName: "Unknown",
          lat: 41.298074843296945,
          lon: -72.90437828862137,
          destinations: { Outbound: { trains: [] }, Inbound: { trains: [] } }
        }
      },
      lines: {},
      alerts: []
    };

    Object.values(staticStopsData).forEach((stop) => {
      //adding stations to transitStatus object
      transitStatus.stations[stop.stopID] = {
        stationID: stop.stopID,
        stationName: stop.stopName,
        lat: stop.stopLat,
        lon: stop.stopLon,
        destinations: { Outbound: { trains: [] }, Inbound: { trains: [] } }
      };
    });

    //adding trains to transitStatus object
    tripUpdatesData.entity.forEach((train, i) => {
      const trainNumber = train.vehicle?.vehicle?.id;
      if (!trainNumber) return; //no train ig

      const tripStartTime = startTimeAndDateToDate(
        train.tripUpdate.trip.startDate,
        train.tripUpdate.trip.startTime,
        tzOffset
      );

      const isScheduled = lastUpdatedUnix + 1000 * 60 * 2 < tripStartTime.valueOf();

      const trainRoute = staticRoutesData[train.tripUpdate?.trip?.routeId];

      const runNumber = trainNumber;
      const isOutbound = trainRoute.routeID > 2 ? parseInt(trainNumber) % 2 == 0 : parseInt(trainNumber) % 2 == 1;
      const trainDirection = isOutbound ? "Outbound" : "Inbound";

      if (train.tripUpdate?.trip?.scheduleRelationship == 3) {
        cancelledTrains[trainNumber] = true;
        return;
      }

      const position = train.vehicle.position ?? { latitude: 0, longitude: 0 };

      const consist = trainConsists[trainNumber] ?? [];
      const consistBasic = consist.map((car) => (car.number ?? 0).toString());
      const isHolidayChristmas = crossCheckTwoArrays(holidayVehiclesArray, consistBasic);

      const leadingCar = consist.length > 0 ? consist[0] : null;

      let finalTrain = {
        lat: position.latitude,
        lon: position.longitude,
        heading: 0, // MNRR doesnt have heading data
        realTime: !isScheduled,
        deadMileage: false,
        line: trainRoute.routeLongName,
        lineCode: train.tripUpdate?.trip?.routeId,
        lineColor: trainRoute.routeColor,
        lineTextColor: trainRoute.routeTextColor,
        dest: "Unknown Dest",
        predictions: [],
        type: "train",
        extra: {
          holidayChristmas: isHolidayChristmas,
          cabCar: leadingCar && !leadingCar.locomotive ? leadingCar.number : null,
          engine: leadingCar && leadingCar.locomotive ? leadingCar.number : null,
          consist,
          scheduleRelationship: train.tripUpdate?.trip?.scheduleRelationship,
          scheduleRelationshipEnum: scheduleRelationshipEnums[train.tripUpdate?.trip?.scheduleRelationship]
        }
      };

      //adding predictions to transitStatus object
      train.tripUpdate?.stopTimeUpdate?.reverse().forEach((stop, i) => {
        const actualStopID = staticStopsData[stop.stopId] ? stop.stopId : "99999";

        if (i == 0) finalTrain.dest = transitStatus.stations[actualStopID].stationName;

        const arr = stop.arrival ? new Date(stop.arrival.time?.low).valueOf() : 0;
        const dep = stop.departure ? new Date(stop.departure.time?.low).valueOf() : 0;
        const time = Math.max(arr, dep) * 1000;

        finalTrain.predictions.push({
          stationID: stop.stopId,
          stationName: transitStatus.stations[actualStopID].stationName,
          actualETA: time,
          noETA: !time,
          realTime: !isScheduled,
          platform: mnrPlatforms[stop.stopId]?.[trainNumber] ?? undefined
        });

        transitStatus.stations[stop.stopId].destinations[trainDirection].trains.push({
          runNumber: runNumber,
          actualETA: time,
          noETA: !time,
          realTime: !isScheduled,
          line: finalTrain.line,
          lineCode: finalTrain.lineCode,
          lineColor: finalTrain.lineColor,
          lineTextColor: finalTrain.lineTextColor,
          destination: finalTrain.dest,
          platform: mnrPlatforms[stop.stopId]?.[trainNumber] ?? undefined,
          extra: { holidayChristmas: isHolidayChristmas }
        });
      });

      finalTrain.predictions = finalTrain.predictions.reverse();
      transitStatus.trains[runNumber] = finalTrain;
    });

    //adding any stations without trains to transitStatus object
    Object.keys(staticRoutesData).forEach((routeID) => {
      const route = staticRoutesData[routeID];

      transitStatus.lines[routeID] = {
        lineCode: routeID,
        lineNameShort: route.routeLongName,
        lineNameLong: route.routeLongName,
        routeColor: route.routeColor,
        routeTextColor: route.routeTextColor,
        stations: route.routeStations,
        hasActiveTrains: false
      };
    });

    Object.keys(transitStatus.trains).forEach((train) => {
      const trainData = transitStatus.trains[train];

      if (!trainData.realTime) return;

      if (transitStatus.lines[trainData.lineCode]) transitStatus.lines[trainData.lineCode].hasActiveTrains = true;
    });

    // removing scheduled trains from stations if theres too many
    Object.keys(transitStatus.stations).forEach((stationKey) => {
      Object.keys(transitStatus.stations[stationKey].destinations).forEach((destination) => {
        transitStatus.stations[stationKey].destinations[destination].trains = transitStatus.stations[
          stationKey
        ].destinations[destination].trains
          .sort((a, b) => a.actualETA - b.actualETA)
          .filter((train, i) => i <= 12 || train.realTime);
      });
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
        message: (alert.alert.descriptionText ?? { translation: [{ text: "" }] }).translation[0].text
          .replaceAll(/<[^>]*>/g, " ")
          .replaceAll("&nbsp;", " ")
          .replaceAll(/\s+/g, " ")
          .trim()
      };
    });

    transitStatus.lastUpdated = lastUpdated;

    Object.keys(scheduledVehicles)
      .sort((aTrip, bTrip) => {
        return scheduledVehicles[aTrip].predictions[0].actualETA - scheduledVehicles[bTrip].predictions[0].actualETA;
      })
      .forEach((runNumber) => {
        const scheduledVehicle = scheduledVehicles[runNumber];

        if (transitStatus.trains[runNumber]) return; // train exists
        if (cancelledTrains[runNumber]) return; // cancelled - TODO handle this better
        transitStatus.trains[runNumber] = {
          ...scheduledVehicle,
          predictions: scheduledVehicle.predictions.map((stop) => {
            return {
              ...stop,
              platform: mnrPlatforms[stop.stationID]?.[runNumber] ?? undefined
            }
          })
        };

        const isOutbound = scheduledVehicle.lineCode > 2 ? parseInt(runNumber) % 2 == 0 : parseInt(runNumber) % 2 == 1;
        const trainDirection = isOutbound ? "Outbound" : "Inbound";

        scheduledVehicle.predictions.forEach((stop) => {
          const actualStopID = transitStatus.stations[stop.stationID] ? stop.stationID : "99999";

          if (transitStatus.stations[actualStopID].destinations[trainDirection].trains.length > 12) return; // too much!

          transitStatus.stations[actualStopID].destinations[trainDirection].trains.push({
            runNumber: runNumber,
            actualETA: stop.actualETA,
            noETA: false,
            realTime: false,
            line: scheduledVehicle.line,
            lineCode: scheduledVehicle.lineCode,
            lineColor: scheduledVehicle.lineColor,
            lineTextColor: scheduledVehicle.lineTextColor,
            destination: scheduledVehicle.dest,
            platform: mnrPlatforms[stop.stationID]?.[runNumber] ?? undefined,
            extra: {}
          });
        });
      });

    return {
      transitStatus,
      amtrakPlatforms: { stations: amtrakPlatforms },
      mnrrPlatforms: { stations: mnrPlatforms },
      lastUpdated: lastUpdated
    };
  } catch (e) {
    console.log(e);
    return false;
  }
};

exports.update = update;
