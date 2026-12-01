const accommodationCitySlugOverrides: Record<string, string> = {
  "אבן מנחם": "even-menachem",
  "אבן ספיר": "even-sapir",
  "אדרת": "aderet",
  "אור עקיבא": "or-akiva",
  "אילת": "eilat-city",
  "אכזיב": "achziv",
  "אלקוש": "elkosh",
  "אמירים": "amirim",
  "אמנון": "amnon",
  "אשדוד": "ashdod",
  "אשקלון": "ashkelon",
  "אשתאול": "eshtaol",
  "באר שבע": "beer-sheva",
  "בוסתן הגליל": "bustan-hagalil",
  "ביריה": "biriya",
  "בית זית": "beit-zayit",
  "בית שאן": "beit-shean",
  "בית שמש": "beit-shemesh",
  "בנימינה": "binyamina",
  "ברכיה": "berekhya",
  "ברק": "barak",
  "בת ים": "bat-yam",
  "גבעת זאב": "givat-zeev",
  "גורן": "goren",
  "גיתה": "gita",
  "גלגל": "gilgal",
  "גפן": "gefen",
  "דישון": "dishon",
  "דלתון": "dalton",
  "הוד השרון": "hod-hasharon",
  "הודיה": "hodaya",
  "הרצליה": "herzliya",
  "זכרון יעקב": "zichron-yaakov",
  "זכריה": "zecharia",
  "זנוח": "zanoah",
  "זרעית": "zarit",
  "חד נס": "had-nes",
  "חדרה": "hadera",
  "חוסן": "hosen",
  "חזון": "hazon",
  "חיפה": "haifa-city",
  "חצור הגלילית": "hatzor-haglilit",
  "טבריה": "tiberias",
  "טפחות": "tefahot",
  "יבנאל": "yavneel",
  "ים המלח": "dead-sea-city",
  "יערה": "yaara",
  "ירושלים": "jerusalem-city",
  "ירכא": "yarka",
  "כליל": "klil",
  "כלנית": "kalanit",
  "כפר ורדים": "kfar-vradim",
  "כפר חנניה": "kfar-hananya",
  "כפר סבא": "kfar-saba",
  "כרם בן זמרה": "kerem-ben-zimra",
  "כרמיאל": "karmiel",
  "לימן": "liman",
  "לפידות": "lapidot",
  "מבועים": "mabuim",
  "מגדל": "migdal",
  "מגן שאול": "magen-shaul",
  "מושבה כנרת": "moshavat-kinneret",
  "מטולה": "metula",
  "מנות": "manot",
  "מנחמיה": "menahemia",
  "מעונה": "meona",
  "מעלה לבונה": "maale-levona",
  "משמר הירדן": "mishmar-hayarden",
  "נהריה": "nahariya",
  "נווה זיו": "neve-ziv",
  "נווה מבטח": "neve-mivtah",
  "נווה מיכאל": "neve-michael",
  "נוף כנרת": "nof-kinneret",
  "נטועה": "netua",
  "ניר בנים": "nir-banim",
  "נתניה": "netanya",
  "ספסופה": "safsufa",
  "עבדון": "avdon",
  "עוצם": "otzem",
  "עזריקם": "azrikam",
  "עין אל-אסד": "ein-al-asad",
  "עין יעקב": "ein-yaakov",
  "עלמה": "alma",
  "עמק חפר": "emek-hefer",
  "עספיא": "isfiya",
  "עפולה": "afula",
  "פוריה": "poriya",
  "פוריה עילית": "poriya-illit",
  "פוריה-כפר עבודה": "poriya-kfar-avoda",
  "פקיעין החדשה": "pekiin-hahadasha",
  "פרדס חנה כרכור": "pardes-hanna-karkur",
  "פרזון": "perazon",
  "פתח תקווה": "petah-tikva",
  "פתחיה": "petahya",
  "צוריאל": "tzuriel",
  "צפריה": "tzafria",
  "צפת": "safed",
  "קידר": "kedar",
  "קיסריה": "caesarea",
  "קצרין": "katzrin",
  "קריית שמונה": "kiryat-shmona",
  "קרית אתא": "kiryat-ata",
  "ראש פינה": "rosh-pina",
  "ראשון לציון": "rishon-lezion",
  "רחובות": "rehovot",
  "שדה אליעזר": "sde-eliezer",
  "שדה דוד": "sde-david",
  "שדה יצחק": "sde-yitzhak",
  "שדה נחמיה": "sde-nehemia",
  "שדה צבי": "sde-tzvi",
  "שדות מיכה": "sdot-micha",
  "שדרות": "sderot",
  "שומרה": "shomera",
  "שזור": "shezor",
  "שלומי": "shlomi",
  "שפר": "shefer",
  "שתולה": "shtula",
  "תירוש": "tirosh",
  "תל אביב": "tel-aviv-city",
  "תלמים": "tlamim",
  "תפרח": "tefah",
};

const hebrewTransliteration: Record<string, string> = {
  "א": "a", "ב": "b", "ג": "g", "ד": "d", "ה": "h", "ו": "v", "ז": "z", "ח": "h", "ט": "t", "י": "y",
  "כ": "k", "ך": "k", "ל": "l", "מ": "m", "ם": "m", "נ": "n", "ן": "n", "ס": "s", "ע": "a", "פ": "p",
  "ף": "f", "צ": "z", "ץ": "z", "ק": "k", "ר": "r", "ש": "sh", "ת": "t",
};

function stableLocationSuffix(value: string) {
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36).slice(0, 5);
}

export function accommodationCitySlug(label: string) {
  const normalized = label.trim().replace(/\s+/g, " ");
  const override = knownAccommodationCitySlug(normalized);
  if (override) return override;
  const transliterated = [...normalized]
    .map((character) => hebrewTransliteration[character] ?? (/^[a-z0-9]$/i.test(character) ? character.toLowerCase() : "-"))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  return `city-${transliterated || "place"}-${stableLocationSuffix(normalized)}`;
}

export function knownAccommodationCitySlug(label: string) {
  return Object.hasOwn(accommodationCitySlugOverrides, label) ? accommodationCitySlugOverrides[label] : undefined;
}

export function knownAccommodationCityLabel(slug: string) {
  return Object.keys(accommodationCitySlugOverrides).find((label) => accommodationCitySlugOverrides[label] === slug);
}
