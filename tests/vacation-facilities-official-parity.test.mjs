import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { buildSergeyAmenityIndex, sergeyAmenityGroups } from "../app/lib/sergey-amenities.ts";
import { acceptedBusinessAmenities, fetchLiveBusinessAmenities, preserveVerifiedPlaceFacilities, propertyAmenityGroupsForDisplay, resolvedBusinessFeatureGroups, withWholePropertyFacilities } from "../app/lib/live-business-amenities.ts";
import { businessAmenitiesResponse } from "../app/api/vii/business-amenities/route.ts";

test("partial supplier metadata does not hide verified shared facilities or resurrect old capacity", () => {
  const current = [{ title: "כללי", items: ["מכבדים שוברי מילואים"] }];
  const archived = [{ title: "מידע", items: ["עד 35 אורחים"] }, { title: "מתחם חיצוני", items: ["בריכת שחייה מחוממת"] }];
  assert.deepEqual(preserveVerifiedPlaceFacilities(current, archived), [...current, archived[1]]);
  const withCurrentPool = [...current, { title: "מתחם חיצוני", items: ["בריכת שחייה"] }];
  assert.deepEqual(preserveVerifiedPlaceFacilities(withCurrentPool, archived), withCurrentPool);
});

test("description fragments keep the supplier taxonomy label without changing full or hidden descriptions", () => {
  const index = buildSergeyAmenityIndex({
    amenity_categories: [{ categoryID: 1, categoryName: "מתחם חיצוני" }],
    amenities: [{ id: 10, title: "בריכת שחייה מחוממת ומקורה", categoryID: 1 }],
  });
  const groups = sergeyAmenityGroups([
    { id: 10, description: "ומגודרת" },
    { id: 10, description: "בגודל 10X4" },
    { id: 10, description: "בריכת שחייה פרטית" },
    { id: 10, description: "בחודשי הקיץ", shown: false },
  ], index);
  assert.deepEqual(groups, [{ title: "מתחם חיצוני", items: [
    "בריכת שחייה מחוממת ומקורה - ומגודרת",
    "בריכת שחייה מחוממת ומקורה - בגודל 10X4",
    "בריכת שחייה פרטית",
  ] }]);
});

test("verified omissions restore property facilities next to context and defer to current named groups", () => {
  const metadata = [{ title: "בסביבת המקום", items: ["בית כנסת"] }];
  const restored = preserveVerifiedPlaceFacilities(metadata, [], "vacation-1");
  assert.deepEqual(restored[0], metadata[0]);
  assert.ok(restored.find(group => group.title === "מתחם חיצוני").items.includes("בריכת שחייה מחוממת ומקורה"));
  assert.deepEqual(preserveVerifiedPlaceFacilities(metadata, [], "vacation-123456"), metadata);

  const current = [...metadata, { title: "מתחם חיצוני", items: ["בריכת שחייה עונתית"] }];
  assert.deepEqual(preserveVerifiedPlaceFacilities(current, [], "vacation-1"), current);
  const fragment = [{ title: "מתחם חיצוני", items: ["ומגודרת", "ג'קוזי ספא"] }];
  const expanded = preserveVerifiedPlaceFacilities(fragment, [], "vacation-2340");
  assert.deepEqual(expanded[0].items, ["בריכת שחייה מחוממת ומקורה - ומגודרת", "ג'קוזי ספא"]);
  assert.deepEqual(preserveVerifiedPlaceFacilities(expanded, [], "vacation-2340"), expanded);
});

test("official list facilities are read when the single-place API has only metadata and nearby places", async () => {
  const fixture = async (url) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/1853")) return Response.json({ id: 1853, active: true, shared_amenities: [1, 3] });
    if (path.endsWith("/types")) return Response.json({
      amenity_categories: [{ categoryID: 1, categoryName: "כללי" }, { categoryID: 2, categoryName: "מתחם חיצוני" }, { categoryID: 3, categoryName: "בסביבת המקום" }],
      amenities: [{ id: 1, categoryID: 1, title: "מכבדים שוברי מילואים" }, { id: 2, categoryID: 2, title: "בריכה חדשה מהספק" },
        { id: 3, categoryID: 3, title: "בית כנסת" }, { id: 4, categoryID: 3, title: "גן שעשועים" }],
    });
    return Response.json({ places: [{ siteID: 1853, shared_amenities: [2, 4] }] });
  };
  const result = await fetchLiveBusinessAmenities({ supplierId: 1853, token: "fixture", fetchImpl: fixture });
  assert.deepEqual(result.groups, [
    { title: "כללי", items: ["מכבדים שוברי מילואים"] },
    { title: "בסביבת המקום", items: ["בית כנסת"] },
    { title: "מתחם חיצוני", items: ["בריכה חדשה מהספק"] },
  ]);
});

test("official category and item order wins over shuffled shared amenity input", () => {
  const index = buildSergeyAmenityIndex({
    amenity_categories: [
      { categoryID: 20, categoryName: "מתחם חיצוני" },
      { categoryID: 10, categoryName: "מתחם פנימי" },
    ],
    amenities: [
      { id: 3, categoryID: 10, title: "נטפליקס", orderInCategory: 2 },
      { id: 2, categoryID: 20, title: "פינת אוכל", orderInCategory: 2 },
      { id: 1, categoryID: 20, title: "בריכת שחייה", orderInCategory: 1 },
      { id: 4, categoryID: 10, title: "מזגן", orderInCategory: 1 },
    ],
  });
  assert.deepEqual(sergeyAmenityGroups([{ id: 3 }, { id: 2 }, { id: 4 }, { id: 1 }], index), [
    { title: "מתחם חיצוני", items: ["בריכת שחייה", "פינת אוכל"] },
    { title: "מתחם פנימי", items: ["מזגן", "נטפליקס"] },
  ]);
});

test("live business amenities use shared amenities only and never room amenities", async () => {
  const fetchImpl = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer secret");
    const path = new URL(url).pathname;
    if (path.endsWith("/vacations/2483")) return Response.json({
      id: 2483,
      active: true,
      shared_amenities: [{ id: 1 }],
      rooms: [{ amenities: [{ id: 2 }] }],
    });
    if (path.endsWith("/vacations/types")) return Response.json({
      amenity_categories: [{ categoryID: 1, categoryName: "מתחם חיצוני" }, { categoryID: 2, categoryName: "אבזור החדר" }],
      amenities: [{ id: 1, categoryID: 1, title: "בריכה" }, { id: 2, categoryID: 2, title: "מיטה זוגית" }],
    });
    return new Response("missing", { status: 404 });
  };
  assert.deepEqual(await fetchLiveBusinessAmenities({ supplierId: 2483, token: "secret", fetchImpl }), {
    groups: [{ title: "מתחם חיצוני", items: ["בריכה"] }],
    source: "biz-shared-amenities",
  });
});

test("live business amenities fall back to the official list taxonomy when detail groups are empty", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const path = new URL(url).pathname;
    if (path.endsWith("/vacations/2483")) return Response.json({ id: 2483, active: true, shared_amenities: [] });
    if (path.endsWith("/vacations/types")) return Response.json({
      amenity_categories: [
        { categoryID: 1, categoryName: "מתחם חיצוני" },
        { categoryID: 2, categoryName: "מתחם פנימי" },
      ],
      amenities: [
        { id: 11, categoryID: 1, title: "בריכה", orderInCategory: 1 },
        { id: 12, categoryID: 2, title: "מטבח מאובזר", orderInCategory: 1 },
      ],
    });
    if (path.endsWith("/vacations")) return Response.json({
      places: [
        { siteID: 12, shared_amenities: [999] },
        { siteID: 2483, shared_amenities: [12, 11] },
      ],
    });
    return new Response("missing", { status: 404 });
  };
  assert.deepEqual(await fetchLiveBusinessAmenities({ supplierId: 2483, token: "secret", fetchImpl }), {
    groups: [
      { title: "מתחם חיצוני", items: ["בריכה"] },
      { title: "מתחם פנימי", items: ["מטבח מאובזר"] },
    ],
    source: "biz-shared-amenities",
  });
  assert.equal(calls.filter((url) => new URL(url).pathname.endsWith("/vacations")).length, 1);
});

test("migrated VII place amenities preserve exact topic grouping without a runtime old-site request", async () => {
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/vacations/2483")) return Response.json({
      id: 2483, active: true, page_url: "https://www.vii.co.il/megic_mia", shared_amenities: [],
    });
    if (path.endsWith("/vacations/types")) return Response.json({ amenity_categories: [], amenities: [] });
    if (path.endsWith("/vacations")) return Response.json({ places: [{ siteID: 2483 }] });
    assert.equal(new URL(url).hostname, "bizonline.co.il");
    return new Response("missing", { status: 404 });
  };
  const result = await fetchLiveBusinessAmenities({ supplierId: 2483, token: "secret", fetchImpl });
  assert.equal(result.source, "migrated-vii-place-amenities");
  assert.ok(result.groups.some((group) => group.title === "מתחם חיצוני" && group.items.includes("בריכת שחייה מגודרת")));
  assert.ok(result.groups.some((group) => group.title === "מתחם פנימי" && group.items.includes("מטבח מאובזר")));
});

test("public endpoint validates input and keeps generation-aware source caching inside the server", async () => {
  const ok = await businessAmenitiesResponse(new Request("https://vii.test/api/vii/business-amenities?id=2483&v=3"), {
    token: async () => "secret",
    load: async () => ({ groups: [{ title: "מתחם חיצוני", items: ["בריכה"] }], source: "biz-shared-amenities" }),
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.deepEqual(await ok.json(), { supplierId: 2483, groups: [{ title: "מתחם חיצוני", items: ["בריכה"] }], source: "biz-shared-amenities" });

  const invalid = await businessAmenitiesResponse(new Request("https://vii.test/api/vii/business-amenities?id=0"), { token: async () => "secret", load: async () => ({ groups: [], source: "biz-shared-amenities" }) });
  assert.equal(invalid.status, 400);
  const invalidVersion = await businessAmenitiesResponse(new Request("https://vii.test/api/vii/business-amenities?id=2483&v=2"), { token: async () => "secret", load: async () => ({ groups: [], source: "biz-shared-amenities" }) });
  assert.equal(invalidVersion.status, 400);
  const unavailable = await businessAmenitiesResponse(new Request("https://vii.test/api/vii/business-amenities?id=2483"), { token: async () => "", load: async () => ({ groups: [], source: "biz-shared-amenities" }) });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("cache-control"), "no-store");
});

test("vacation pages hydrate official groups without inventing a general group or merging room features", async () => {
  const source = await readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
  assert.match(source, /\/api\/vii\/business-amenities\?id=/);
  assert.match(source, /resolvedBusinessFeatureGroups\(liveFeatureGroups, property\.featureGroups\)/);
  assert.doesNotMatch(source, /title: "כללי"/);
  assert.doesNotMatch(source, /supplierDetail\.rooms\.flatMap\(\(room\) => room\.features\)/);
});

test("the public endpoint returns verified shared groups during a supplier outage only for a published place", async () => {
  const groups = [{ title: "מתחם חיצוני", items: ["בריכה"] }];
  const db = { prepare: () => ({ bind: (world, id) => ({
    first: async () => world === "vacations" && id === 2483
      ? { summaryJson: "{}", detailJson: JSON.stringify({ featureGroups: groups, rooms: [{ featureGroups: [{ title: "יחידה", items: ["מיטה"] }] }] }) }
      : null,
  }) }) };
  const dependencies = {
    token: async () => "fixture",
    load: async () => { throw new Error("supplier_unavailable"); },
    accepted: (id) => acceptedBusinessAmenities(id, db),
  };
  const good = await businessAmenitiesResponse(new Request("https://vii.test/api/vii/business-amenities?id=2483&v=3"), dependencies);
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), { supplierId: 2483, groups, source: "accepted-vii-place-amenities" });
  const withdrawn = await businessAmenitiesResponse(new Request("https://vii.test/api/vii/business-amenities?id=857&v=3"), dependencies);
  assert.equal(withdrawn.status, 503, "the migrated snapshot cannot restore a withdrawn place");
});

test("empty live enrichment never erases accepted amenity groups after slider navigation", () => {
  const accepted = [
    { title: "מתחם חיצוני", items: ["בריכת שחייה", "ג'קוזי"] },
    { title: "מטבח מאובזר", items: ["מקרר", "מכונת אספרסו"] },
  ];
  assert.deepEqual(resolvedBusinessFeatureGroups([], accepted), accepted);
  assert.deepEqual(resolvedBusinessFeatureGroups(null, accepted), accepted);
  assert.deepEqual(resolvedBusinessFeatureGroups([{ title: "חי", items: [] }], accepted), accepted);

  const live = [{ title: "מתחם חיצוני", items: ["בריכה מחוממת"] }];
  assert.deepEqual(resolvedBusinessFeatureGroups(live, accepted), [...live, accepted[1]]);
});

test("verified whole-place rentals expose villa facilities while preserving the scope of bedroom details", () => {
  const shared = [{ title: "מתחם חיצוני", items: ["מטבח חיצוני"] }];
  const room = {
    id: 4645, quantity: 1, bedrooms: 1,
    featureGroups: [
      { title: "מתחם חיצוני", items: ["מטבח  חיצוני", "בריכת שחייה מחוממת ומגודרת"] },
      { title: "חדר שינה 1", items: ["מיטה זוגית"] },
    ],
    features: ["מיטה זוגית", "בריכת שחייה מחוממת ומגודרת", "חניה פרטית"],
  };
  const property = { scenario: "single", units: 1 };
  assert.deepEqual(withWholePropertyFacilities(shared, property, [room]), [
    { title: "מתחם חיצוני", items: ["מטבח חיצוני", "בריכת שחייה מחוממת ומגודרת"] },
    { title: "מתקנים", items: ["חניה פרטית"] },
  ]);
  assert.equal(withWholePropertyFacilities(shared, { scenario: "multi", units: 2 }, [room]), shared);
  assert.equal(withWholePropertyFacilities(shared, property, [room, { ...room, id: 4646 }]), shared);
  assert.equal(withWholePropertyFacilities(shared, property, [{ ...room, quantity: 2 }]), shared);
  assert.equal(withWholePropertyFacilities(shared, property, [{ ...room, id: undefined }]), shared);
  assert.deepEqual(shared[0].items, ["מטבח חיצוני"]);
});

test("QQQAAA permanently checks official vacation amenity groups", async () => {
  const quality = await readFile(new URL("../app/lib/quality-platform.ts", import.meta.url), "utf8");
  assert.match(quality, /checkId: "api\.vacation\.amenity-groups"/);
  assert.match(quality, /\/api\/vii\/business-amenities\?id=2483/);
  assert.match(quality, /"מתחם חיצוני", "מתחם פנימי"/);
});

test("property presentation preserves shared topics and excludes room facts and managed highlights from the flat fallback", () => {
  const shared = [{ title: "מתחם חיצוני", items: ["בריכה"] }];
  const flat = ["בריכה", "מטבח ביחידה", "נוף פתוח", " בריכה "];
  const separate = ["מטבח ביחידה", "נוף  פתוח"];
  assert.deepEqual(propertyAmenityGroupsForDisplay(shared, flat, separate), shared);
  assert.deepEqual(propertyAmenityGroupsForDisplay([], flat, separate), [{ title: "מתקנים", items: ["בריכה"] }]);
  assert.deepEqual(propertyAmenityGroupsForDisplay([], ["נוף פתוח"], separate), []);
});

test("general capacity keeps the supplier total and drops any room breakdown", () => {
  const legacy = "כמות אורחים מקסימלית במתחם 14 , (מבוגרים 2, ילדים 1)";
  const secondPlace = "כמות אורחים מקסימלית במתחם 30 , (מבוגרים 14, ילדים 16)";
  const shared = [{ title: "מידע", items: [legacy, "סך הכל חדרי שינה במתחם 4"] }];
  assert.deepEqual(propertyAmenityGroupsForDisplay(shared, [], []), [{
    title: "מידע", items: ["כמות אורחים מקסימלית במתחם: 14", "סך הכל חדרי שינה במתחם 4"],
  }]);
  assert.equal(shared[0].items[0], legacy);
  assert.deepEqual(propertyAmenityGroupsForDisplay([], [secondPlace, "בריכה"], []), [{
    title: "מתקנים", items: ["כמות אורחים מקסימלית במתחם: 30", "בריכה"],
  }]);
  assert.equal(propertyAmenityGroupsForDisplay(shared, [], [], "en")[0].items[0], "Maximum guests at the property: 14");
});

test("the initial supplier page uses accepted place groups instead of transient card preview features", async () => {
  const source = await readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!supplierDetail\) \{\s*const featureGroups = base.featureGroups\?\.length \? base.featureGroups : legacyPlaceFeatureGroups\(base.slug\)/);
  assert.match(source, /const flatSharedFeatures = supplierSiteID \? supplierDetail\?\.features \|\| \[\] : property\.features/);
  assert.match(source, /propertyAmenityGroupsForDisplay\(\s*featureGroups,\s*flatSharedFeatures/);
});

test("a named supplier sleeping space stays out of the single-property facilities section", () => {
  const shared = [{ title: "מתחם חיצוני", items: ["בריכה"] }];
  const room = {
    id: 3423, name: "צימר ויקטוריה", bedrooms: 1, quantity: 1,
    features: ["מיטה זוגית", "מסך LCD", "חניה פרטית"],
    featureGroups: [
      { title: "צימר ויקטוריה", items: ["מיטה זוגית", "מסך LCD"] },
      { title: "כללי", items: ["חניה פרטית"] },
    ],
  };
  assert.deepEqual(withWholePropertyFacilities(shared, { scenario: "single", units: 1 }, [room]), [
    ...shared,
    { title: "כללי", items: ["חניה פרטית"] },
  ]);
});

test("a parenthesized bedroom qualifier stays with the room and out of the property's shared facilities", async () => {
  const { verifiedBedroomGroupsFromRoom } = await import("../app/lib/verified-sleeping-rooms.ts");
  const bedroom = { title: "חדר שינה 1 ( סוויטת הורים )", items: ["מיטה זוגית", "מסך LCD", "חדר רחצה פרטי"] };
  const lounge = { title: "מתחם פנימי", items: ["סלון מעוצב"] };
  const room = { id: 42, name: "וילה", bedrooms: 1, quantity: 1, featureGroups: [bedroom, lounge], features: [...bedroom.items, ...lounge.items] };
  const shared = [{ title: "מתחם חיצוני", items: ["בריכת שחייה"] }];
  assert.deepEqual(verifiedBedroomGroupsFromRoom(room), [bedroom]);
  assert.deepEqual(withWholePropertyFacilities(shared, { scenario: "single", units: 1 }, [room]), [...shared, lounge]);
  assert.deepEqual(propertyAmenityGroupsForDisplay([bedroom, ...shared], [], []), shared);
  assert.deepEqual(propertyAmenityGroupsForDisplay([bedroom], room.features, []), [{ title: "מתקנים", items: lounge.items }]);
  assert.deepEqual(preserveVerifiedPlaceFacilities([bedroom, ...shared]), shared);
});

test("Rafael restores verified place facilities when Biz reports only the observed partial shared inventory", async () => {
  const fixture = {
    shared_amenities: [1, 2, 3, 4],
    rooms: [{ amenities: [5] }],
  };
  const taxonomy = {
    amenity_categories: [
      { categoryID: 1, categoryName: "כללי" },
      { categoryID: 2, categoryName: "מתחם חיצוני" },
      { categoryID: 3, categoryName: "נוף" },
    ],
    amenities: [
      { id: 1, categoryID: 1, title: "מכבדים שוברי מילואים" },
      { id: 2, categoryID: 2, title: "פינת אוכל" },
      { id: 3, categoryID: 2, title: "פינת ישיבה" },
      { id: 4, categoryID: 3, title: "נוף גלילי משגע" },
      { id: 5, categoryID: 1, title: "מיטה זוגית" },
    ],
  };
  const fetchImpl = async input => {
    const path = new URL(input).pathname;
    if (path.endsWith("/types")) return Response.json(taxonomy);
    if (path.endsWith("/2004")) return Response.json({ id: 2004, active: true, ...fixture });
    return new Response(null, { status: 404 });
  };

  const apiGroups = sergeyAmenityGroups(fixture.shared_amenities, buildSergeyAmenityIndex(taxonomy));
  const live = await fetchLiveBusinessAmenities({ supplierId: 2004, token: "fixture", fetchImpl });
  const db = { prepare: () => ({ bind: (world, id) => ({
    first: async () => world === "vacations" && id === 2004
      ? { summaryJson: JSON.stringify({ scenario: "multi", units: 3 }), detailJson: JSON.stringify({
        featureGroups: apiGroups, rooms: [{ featureGroups: [{ title: "חדר שינה", items: ["מיטה זוגית"] }] }],
      }) }
      : null,
  }) }) };
  const accepted = await acceptedBusinessAmenities(2004, db);
  assert.deepEqual(live.groups, accepted.groups);
  const outdoor = live.groups.find(group => group.title === "מתחם חיצוני");
  assert.equal(outdoor.items.filter(item => item === "פינת ישיבה").length, 1);
  assert.ok(outdoor.items.includes("בריכת שחייה מחוממת ומקורה"));
  assert.ok(outdoor.items.includes("פינת מנגל"));
  assert.ok(live.groups.some(group => group.title === "מתחם פנימי" && group.items.includes("מטבח מאובזר")));
  assert.ok(!live.groups.flatMap(group => group.items).includes("מיטה זוגית"));
  assert.ok(!live.groups.some(group => group.title === "מידע"));

  const verified = live.groups;
  assert.equal(preserveVerifiedPlaceFacilities(apiGroups, verified, "vacation-164"), apiGroups);
  const recovered = [{ title: "מתחם חיצוני", items: ["בריכת שחייה עונתית", "פינת אוכל"] }];
  assert.equal(preserveVerifiedPlaceFacilities(recovered, verified, "vacation-2004"), recovered);
});

test("public monitors require supplier and unit identity and fail for the right fact in the wrong scope", async () => {
  const { executeQualityCheck, qualityRegistry } = await import("../app/lib/quality-platform.ts");
  const checks = qualityRegistry.filter(row => row.checkId.startsWith("api.amenities."));
  assert.equal(checks.length, 7);
  for (const check of checks) {
    const expected = check.amenityScopes;
    const room = expected.room;
    const property = {
      features: expected.property || [],
      rooms: room ? [{ id: room.id, features: room.facts,
        featureGroups: room.group ? [{ title: room.group, items: room.facts }] : [] }] : [],
    };
    const payload = { entry: { supplierId: expected.supplierId, detail: property } };
    const execute = data => executeQualityCheck(check, "https://vii.test", async () => Response.json(data));
    assert.equal((await execute(payload)).status, "passed", check.checkId);
    assert.equal((await execute({ entry: { ...payload.entry, supplierId: 999999 } })).status, "failed");
    if (room) {
      const wrongRoom = { ...property, rooms: [{ ...property.rooms[0], id: room.id + 1 }] };
      assert.equal((await execute({ entry: { ...payload.entry, detail: wrongRoom } })).status, "failed");
    }
    if (expected.property) {
      const wrongScope = { ...property, features: [], rooms: [...property.rooms, { id: 777, features: expected.property }] };
      assert.equal((await execute({ entry: { ...payload.entry, detail: wrongScope } })).status, "failed");
    }
  }
});

test("a partial refresh cannot briefly erase a populated property group while other groups load", () => {
  const verified = [{ title: "מתחם חיצוני", items: ["בריכה", "פינת אוכל", "פינת ישיבה", "מדשאות", "מנגל"] },
    { title: "מתחם פנימי", items: ["מטבח", "מזגן", "מסך", "מקרר", "תנור"] }];
  const partial = [{ title: "מתחם חיצוני", items: ["פינת אוכל", "פינת ישיבה"] }];
  assert.deepEqual(resolvedBusinessFeatureGroups(partial, verified), verified);
});
