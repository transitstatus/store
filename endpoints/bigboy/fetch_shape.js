const fs = require("fs");

const fetchShapes = async () => {
  let offset = 0;
  let exceededTransferLimit = true;

  let finalShape = { type: "FeatureCollection", features: [] };

  while (exceededTransferLimit) {
    const data = await fetch(
      `https://services8.arcgis.com/9H7qVqQfYcJAmCox/arcgis/rest/services/UP_STEAM_PUBLIC/FeatureServer/1/query?f=geojson&where=1%3D1&outFields=*&resultOffset=${offset}&resultRecordCount=2000`
    ).then((res) => res.json());

    if (data?.properties?.exceededTransferLimit) {
      exceededTransferLimit = true;
    } else {
      exceededTransferLimit = false;
    }

    finalShape.features.push(...data.features);

    console.log(`Fetched with offset ${offset} - full feature length of ${finalShape.features.length}`);

    offset += 2000;
  }

  fs.writeFileSync(`${__dirname}/shape.geojson`, JSON.stringify(finalShape), { encoding: "utf8" });
};

fetchShapes();
