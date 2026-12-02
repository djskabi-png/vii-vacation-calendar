import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

const { totalBedroomCountFromRooms, totalVerifiedBedroomCount, verifiedBedroomGroupsFromRoom, verifiedSleepingRoomsFromProperty } = await import("../app/lib/verified-sleeping-rooms.ts");

test("actual unit preview uses supplied ungrouped bed facts and keeps the declared bedroom count", async () => {
  const fixture=JSON.parse(await readFile(new URL("./fixtures/vacation-1296-public-detail-20261108.json",import.meta.url),"utf8"));
  const room=(fixture.entry?.detail || fixture.detail || fixture).rooms[0];
  const business=await readFile(new URL("../app/business/client-page.tsx",import.meta.url),"utf8");
  const ast=ts.createSourceFile("business.tsx",business,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let initializer; const visit=n=>{if(ts.isVariableDeclaration(n)&&n.name.getText(ast)==="sleepingPreviewGroups")initializer=n.initializer;ts.forEachChild(n,visit);};visit(ast);
  assert.ok(initializer,"unit preview must use current supplier sleeping facts");
  const code=ts.transpileModule("const result="+initializer.getText(ast)+";",{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const groups=Function("room","verifiedSleepingRoomsFromProperty",code+";return result;")(room,verifiedSleepingRoomsFromProperty);
  assert.ok(groups.flatMap(g=>g.items).includes("מיטה זוגית"));
  assert.ok(groups.flatMap(g=>g.items).includes("ספה נפתחת"));
  const componentSource=await readFile(new URL("../app/components/room-sleeping-preview.tsx",import.meta.url),"utf8");
  const js=ts.transpileModule(componentSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}};
  Function("require","module","exports",js)(name=>name==="react"?{useState:()=>[false,()=>{}]}:name==="react/jsx-runtime"?jsx:{useSiteLanguage:()=>({translate:x=>x})},module,module.exports);
  const html=renderToStaticMarkup(module.exports.RoomSleepingPreview({roomName:room.name,groups,bedroomCount:3}));
  assert.match(html,/3 חדרי שינה/);assert.match(html,/מיטה זוגית/);assert.doesNotMatch(html,/סוגי המיטות נמסרים/);
});

test("a verified bedroom count survives a supplier group whose title is not a bedroom", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{
      name: "צימרבוס בכנרת",
      quantity: 1,
      bedrooms: 1,
      features: ["מיטה זוגית", "בר עם כסאות בר", "מטבחון", "חדר רחצה פרטי"],
      featureGroups: [{ title: "צימרבוס", items: ["מיטה זוגית", "מטבחון"] }],
      images: [],
      supplierRoomID: 4396,
    }],
  });

  assert.deepEqual(rooms.map(({ name, bedroomCount, details, availableUnits }) => ({ name, bedroomCount, details, availableUnits })), [{
    name: "חדר שינה אחד",
    bedroomCount: 1,
    details: ["מיטה זוגית"],
    availableUnits: undefined,
  }]);
});

test("explicit bedroom groups remain authoritative and separate", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "multi",
    rooms: [{
      name: "הווילה",
      quantity: 2,
      bedrooms: 2,
      features: ["מיטה זוגית", "מטבחון"],
      featureGroups: [
        { title: "חדר שינה 1 - הורים", items: ["מיטה זוגית"] },
        { title: "חדר שינה 2", items: ["2 מיטות יחיד"] },
      ],
      images: [],
      supplierRoomID: 77,
    }],
    availableUnitCounts: { 77: 1 },
  });

  assert.deepEqual(rooms.map(({ name, unitName, bedroomCount, totalUnits, availableUnits }) => ({ name, unitName, bedroomCount, totalUnits, availableUnits })), [
    { name: "חדר שינה 1 - הורים", unitName: "הווילה", bedroomCount: 1, totalUnits: 2, availableUnits: 1 },
    { name: "חדר שינה 2", unitName: "הווילה", bedroomCount: 1, totalUnits: 2, availableUnits: 1 },
  ]);
});

test("supplier suites fill the declared bedroom list without adding an auxiliary sleeping area", () => {
  const room = {
    bedrooms: 5,
    featureGroups: [
      ...Array.from({ length: 4 }, (_, index) => ({ title: `סוויטה ${index + 1}`, items: ["מיטה זוגית", "מסך LCD"] })),
      { title: "חדר שינה 5", items: ["מיטה זוגית", "מזגן"] },
      { title: "חדר מרתף", items: ["2 מיטות קומותיים", "ספה נפתחת"] },
    ],
  };

  assert.deepEqual(verifiedBedroomGroupsFromRoom(room).map((group) => group.title), [
    "סוויטה 1", "סוויטה 2", "סוויטה 3", "סוויטה 4", "חדר שינה 5",
  ]);
  const rooms = verifiedSleepingRoomsFromProperty({ scenario: "single", rooms: [{ name: "וילה ליאור", quantity: 1, features: [], ...room }] });
  assert.equal(rooms.length, 5);
  assert.equal(totalVerifiedBedroomCount(rooms), 5);
});

test("supplier titles such as room 1 remain verified bedroom groups and preserve complex totals", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "multi",
    rooms: [
      { name: "וילה סירקל", quantity: 2, bedrooms: 8, features: [], featureGroups: Array.from({ length: 8 }, (_, index) => ({ title: `חדר ${index + 1}`, items: ["מיטה זוגית", "חדר רחצה פרטי"] })) },
      { name: "וילה סירקל 1", quantity: 1, bedrooms: 8, features: [], featureGroups: Array.from({ length: 8 }, (_, index) => ({ title: `חדר ${index + 1}`, items: ["מיטה זוגית", "חדר רחצה פרטי"] })) },
    ],
  });

  assert.equal(rooms.length, 16);
  assert.equal(rooms[0].name, "חדר 1");
  assert.deepEqual(rooms[0].details, ["מיטה זוגית", "חדר רחצה פרטי"]);
  assert.equal(totalBedroomCountFromRooms([{ bedrooms: 8, quantity: 2 }, { bedrooms: 8, quantity: 1 }]), 24);
  assert.equal(totalVerifiedBedroomCount(rooms), 24);
});

test("Ahuzat Yosef exposes six named bedrooms and only supplier-attributed photos and bed facts", async () => {
  const catalog = JSON.parse(await readFile(new URL("../app/data/sergey-place-details.json", import.meta.url), "utf8"));
  const { rooms, galleryGroups } = catalog.details["vacation-279"];
  const sleeping = verifiedSleepingRoomsFromProperty({ rooms, galleryGroups, scenario: "single" });
  assert.deepEqual(sleeping.map(room => room.name), [
    "סוויטת אודם", "סוויטת שוהם", "חדר שינה נוסף ( בסוויטת שוהם )",
    "סוויטת לשם", "סוויטת ברקת", "מיני סוויטה - ספיר",
  ]);
  assert.equal(totalVerifiedBedroomCount(sleeping), 6);
  assert.equal(sleeping[0].galleryImage, undefined);
  assert.ok(sleeping[2].details.includes("מיטת יחיד"));
  assert.ok(sleeping[3].galleryImage);
});

test("a partial room layout retains the total without inventing missing room facts", () => {
  const sleeping = verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{
      name: "וילה",
      quantity: 1,
      bedrooms: 4,
      featureGroups: [
        { title: "חדר שינה 1", items: ["מיטת יחיד"] },
        { title: "סוויטת הורים", items: ["מרפסת"] },
      ],
    }],
  });
  assert.equal(totalVerifiedBedroomCount(sleeping), 4);
  assert.equal(sleeping.length, 2);
  assert.deepEqual(sleeping[1].details, []);
  assert.equal(sleeping[1].bedroomCount, 3);
});

test("ungrouped bed text without a bedroom count does not fabricate a sleeping section", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{ name: "יחידה", quantity: 1, bedrooms: 0, features: ["מיטה זוגית"], featureGroups: [], images: [] }],
  });
  assert.deepEqual(rooms, []);
});

test("declared bedroom without supplier bed facts stays empty instead of showing confirmation placeholder", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{ name: "יחידת L85-38", quantity: 1, bedrooms: 1, features: [], featureGroups: [], images: [] }],
  });
  assert.equal(rooms.length, 1);
  assert.deepEqual(rooms[0].details, []);
  assert.equal(rooms[0].details.includes("סוגי המיטות נמסרים באישור המקום"), false);
});

test("supplier-grouped bed facts render without fabricating a bedroom count", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{ name: "יחידה", quantity: 1, bedrooms: 0, features: ["מיטה זוגית"], featureGroups: [{ title: "היחידה", items: ["מיטה זוגית"] }], images: [] }],
  });
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].bedroomCount, 0);
  assert.deepEqual(rooms[0].details, ["מיטה זוגית"]);
});

test("accepted runtime rooms without a legacy features array still render sleeping details", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{
      name: "יחידה מרשומת עבר",
      quantity: 1,
      bedrooms: 1,
      featureGroups: [{ title: "היחידה", items: ["מיטה זוגית"] }],
    }],
  });

  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].name, "חדר שינה אחד");
  assert.deepEqual(rooms[0].details, ["מיטה זוגית"]);
});

test("every vacation supplier room with a verified bedroom count produces where-you-sleep content", async () => {
  const catalog = JSON.parse(await readFile(new URL("../app/data/sergey-place-details.json", import.meta.url), "utf8"));
  const verifiedRooms = Object.entries(catalog.details).flatMap(([placeId, detail]) =>
    (detail.rooms || []).filter((room) => room.bedrooms > 0).map((room) => ({ placeId, room }))
  );
  assert.ok(verifiedRooms.length > 100, "expected broad supplier coverage");

  const missing = verifiedRooms.filter(({ room }) => !verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{
      name: room.name,
      quantity: room.quantity,
      bedrooms: room.bedrooms,
      features: room.features || [],
      featureGroups: room.featureGroups || [],
      images: room.images || [],
      supplierRoomID: room.id,
    }],
  }).length);

  assert.deepEqual(missing.map(({ placeId, room }) => `${placeId}:${room.id}`), []);
});

test("Rafael's named supplier spaces expose every room fact, without other unit or complex amenities", async () => {
  const catalog = JSON.parse(await readFile(new URL("../app/data/sergey-place-details.json", import.meta.url), "utf8"));
  const { rooms } = catalog.details["vacation-2004"];
  assert.deepEqual(rooms.map(room => room.id), [3421, 3422, 3423]);

  for (const room of rooms) {
    const namedSpace = room.featureGroups.find(group => group.title === room.name);
    assert.ok(namedSpace);
    const sourceRoom = {
      ...room,
      featureGroups: [{ title: "מתחם חיצוני", items: ["בריכת שחייה מחוממת ומקורה"] }, ...room.featureGroups],
    };
    const sleeping = verifiedSleepingRoomsFromProperty({ scenario: "multi", rooms: [sourceRoom] });
    assert.deepEqual(sleeping.map(({ name, details, bedroomCount }) => ({ name, details, bedroomCount })), [{
      name: namedSpace.title,
      details: namedSpace.items,
      bedroomCount: 1,
    }]);
    assert.ok(sleeping[0].details.includes("מיטה זוגית"));
    assert.ok(sleeping[0].details.includes("מסך LCD"));
  }
});

test("mixed supplier sleeping facts survive a fallback where no space has an exact unit title", () => {
  const rooms = verifiedSleepingRoomsFromProperty({
    scenario: "single",
    rooms: [{
      name: "סוויטה",
      quantity: 1,
      bedrooms: 1,
      featureGroups: [{ title: "מפרט הצימר", items: ["מיטה זוגית", "בריכה"] }],
      features: ["ספה נפתחת", "מקפיא"],
    }],
  });

  assert.deepEqual(rooms[0].details, ["מיטה זוגית", "ספה נפתחת"]);
});
