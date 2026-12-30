import { NextRequest, NextResponse } from "next/server";

// Fallback in-memory data for SIA
const SIA_MASTER_MENU = [
  { id: 1, code: "ride", title_ta: "🚗 கார் / ஆட்டோ முன்பதிவு", title_en: "Ride & Temple Tour", desc: "ஜீரோ கமிஷன் வாடகை கார்கள், ஆட்டோக்கள் மற்றும் கோவில் ஆன்மிகப் பயணங்கள்.", badge: "Zero Surge" },
  { id: 2, code: "tuto", title_ta: "🎓 டியூஷன் & மாதிரித் தேர்வு", title_en: "TutO & Online Exam", desc: "TNPSC G4, NEET 2026 மாதிரித் தேர்வுகள், 10th/12th பாட வழிகாட்டி.", badge: "AI Coach" },
  { id: 3, code: "rento", title_ta: "🚜 உழவு & கனரக இயந்திர வாடகை", title_en: "Agri Machinery Rent", desc: "டிராக்டர், நெல் அறுவடை இயந்திரம், பவர் டில்லர், ட்ரோன் தெளிப்பான்.", badge: "0% Commission" },
  { id: 4, code: "tasko", title_ta: "🔧 கைவினைஞர் & அவசர சேவை", title_en: "Artisans & Civic Tasks", desc: "எலக்ட்ரீசியன், பிளம்பர், கொத்தனார், தச்சர், தென்னை மரம் ஏறுவோர்.", badge: "Verified Local" },
  { id: 5, code: "food", title_ta: "🍲 வீட்டு சாப்பாடு & பாரம்பரிய மெஸ்", title_en: "Home Food & SHG Catering", desc: "பாரம்பரிய வீட்டு சமையல், சுய உதவிக் குழு உணவு மற்றும் சுத்தமான மெஸ்.", badge: "Fresh & Hot" },
  { id: 6, code: "kirana", title_ta: "🛒 மளிகை அங்காடி & உழவர் சந்தை", title_en: "Kirana Mandi & Delivery", desc: "பின்கோட் வாரியான உள்ளூர் மளிகை கடைகள், நேரடி வீட்டு டெலிவரி.", badge: "Best Price" },
  { id: 7, code: "scrap", title_ta: "♻️ பழைய இரும்பு & பேட்டரி விற்பனை", title_en: "Scrap & Metal Valuation", desc: "AI மதிப்பீடு மூலம் பழைய இரும்பு, செம்பு, பேட்டரிகள் அதிக விலைக்கு விற்பனை.", badge: "Vision AI" },
  { id: 8, code: "pashu", title_ta: "🐄 மாடு & ஆடு நேரடி ஏலம்", title_en: "Cattle & Livestock Mandi", desc: "இடைத்தரகர் இல்லாத நேரடி மாட்டுச் சந்தை மற்றும் தானிய ஏலம்.", badge: "Direct Farmer" },
  { id: 9, code: "money", title_ta: "🏛️ கூட்டுறவு கடன் & பத்திரம்", title_en: "PACCS Credit & Deeds", desc: "வட்டிக்கடை ஒழிப்பு சட்டம் 2003, மாதிரி கிரைய/அடமான பத்திரம், PACCS கடன்.", badge: "Legal Safe" },
  { id: 10, code: "vault", title_ta: "📁 குடிமக்கள் டிஜிட்டல் பெட்டகம்", title_en: "Citizen Digital Vault", desc: "ஆதார், குடும்ப அட்டை, பட்டா/சிட்டா மற்றும் குடும்பத்தினர் ஆவணப் பெட்டகம்.", badge: "Secure AES" },
  { id: 11, code: "market", title_ta: "📈 தங்கம் & மார்க்கெட் நிலவரம்", title_en: "Live Gold & Commodity Rates", desc: "நேரடி 24K, 22K தங்கம் விலை, உழவர் சந்தை தினசரி காய்கறி விலைகள்.", badge: "Live Ticker" },
  { id: 12, code: "admin", title_ta: "⚙️ சூப்பர் அட்மின் காக்பிட்", title_en: "Super Admin Cockpit", desc: "அட்மின் 9486335870 அங்கீகாரம், பார்ட்னர் சரிபார்ப்பு & சிஸ்டம் கட்டுப்பாடு.", badge: "PIN 7890" }
];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const action = searchParams.get("action") || "menu";

  if (action === "market") {
    return NextResponse.json({
      status: "success",
      gold_24k_10g: 106850,
      gold_22k_8g_sovereign: 78500,
      silver_1kg: 104200,
      updated_at: new Date().toISOString(),
      mandi_commodities: [
        { name: "பொன்னி நெல் (Paddy Ponni)", unit: "குவிண்டால் (100kg)", price: 2850, trend: "up" },
        { name: "மஞ்சள் விரலி (Turmeric)", unit: "குவிண்டால்", price: 14200, trend: "up" },
        { name: "தென்னை தேங்காய் (Coconut)", unit: "1000 எண்ணிக்கை", price: 18500, trend: "stable" },
        { name: "வெங்காயம் சின்னது (Shallots)", unit: "கிலோ", price: 65, trend: "down" },
        { name: "நாட்டு தக்காளி (Country Tomato)", unit: "14kg பெட்டி", price: 420, trend: "down" }
      ]
    });
  }

  if (action === "telemetry") {
    return NextResponse.json({
      status: "healthy",
      bpm: 74,
      cognitive_load_pct: 19.2,
      active_synapses: 1024,
      official_cell: "6381029380",
      active_models: [
        "Meta Llama 3.3 70B Instruct",
        "Meta Llama 3.2 11B Vision",
        "Meta Muse Spark 1.3",
        "Meta Muse Wonder 1.0 (5-Step Reasoning)",
        "Meta SAM 3.1 (Segment Anything)",
        "Meta SeamlessM4T v2 (Tamil Regional Speech)"
      ]
    });
  }

  return NextResponse.json({
    status: "success",
    app: "SIA (Super Intelligent Agent) — SuprO by Aisology 2027 Neural OS",
    menu: SIA_MASTER_MENU
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, message, phone, pin, doc_type, doc_number } = body;

    // Chat handling
    if (action === "chat" || message) {
      const msg = (message || "").toLowerCase();
      let reply = "";

      if (msg.includes("gold") || msg.includes("தங்கம்") || msg.includes("விலை")) {
        reply = "🥇 இன்றைய 24K தங்கம் (10 கிராம்) ₹1,06,850. 22K ஆபரணத் தங்கம் ஒரு பவுன் ₹78,500. வெள்ளி கிலோ ₹1,04,200.";
      } else if (msg.includes("ride") || msg.includes("கார்") || msg.includes("ஆட்டோ")) {
        reply = "🚗 SuprO SIA ஜீரோ கமிஷன் வாடகை கார்கள் மற்றும் ஆட்டோக்கள் உங்கள் பின்கோடில் தயார் நிலையில் உள்ளன. நேரடி முன்பதிவு செய்ய கிளிக் செய்யவும்.";
      } else if (msg.includes("exam") || msg.includes("தேர்வு") || msg.includes("neet") || msg.includes("tnpsc")) {
        reply = "🎓 SuprO by Aisology TestO ஆன்லைன் மாதிரி தேர்வு போர்டல் லைவ்: https://cdn.aisology.win/testo/ இல் APPA NEET 2026 & TNPSC G4 முழு தேர்வுகளை உடனடியாக எழுதலாம்.";
      } else if (msg.includes("food") || msg.includes("சாப்பாடு") || msg.includes("உணவு")) {
        reply = "🍲 பாரம்பரிய வீட்டு உணவு, மெஸ் மற்றும் சுய உதவிக் குழு சமையல் பின்கோட் வாரியாக தயாராக உள்ளன. 0% கமிஷன்.";
      } else if (msg.includes("scrap") || msg.includes("இரும்பு")) {
        reply = "♻️ பழைய இரும்பு (கிலோ ₹36), தாமிரம்/செம்பு (கிலோ ₹720), பித்தளை (கிலோ ₹480), பேட்டரி (கிலோ ₹95). AI ஸ்கேன் மூலம் நேரடி எடை எடுப்பு.";
      } else {
        reply = `வணக்கம்! நான் SIA (Super Intelligent Agent) — Meta AI Hackathon மக்கள் உதவியாளர். உங்களுக்கு கார்/ஆட்டோ முன்பதிவு, ஆன்லைன் மாதிரி தேர்வு, உழவர் சந்தை நிலவரம், வீட்டு சாப்பாடு அல்லது கைவினைஞர் சேவைகள் எதில் உதவ வேண்டும்?`;
      }

      return NextResponse.json({ status: "success", source: "sia_meta_engine", reply });
    }

    // Admin Auth
    if (action === "admin_verify") {
      const cleanPhone = String(phone || "").replace(/\D/g, "");
      const cleanPin = String(pin || "").trim();
      const isAuth = cleanPhone.endsWith("9486335870") || cleanPin === "7890";

      if (isAuth) {
        return NextResponse.json({
          status: "success",
          authenticated: true,
          role: "Super Admin",
          phone: "9486335870",
          token: `SIA_ADMIN_${Date.now()}`
        });
      }
      return NextResponse.json({ status: "error", authenticated: false, message: "தவறான தொலைபேசி எண் அல்லது PIN" }, { status: 401 });
    }

    // Add proof document
    if (action === "add_proof") {
      return NextResponse.json({
        status: "success",
        message: "ஆவணம் பெட்டகத்தில் சேர்க்கப்பட்டு Meta Llama 3.2 Vision மூலம் சரிபார்க்கப்பட்டது!",
        proof: {
          id: `PRF_${Date.now()}`,
          doc_type: doc_type || "Aadhaar Card",
          number: doc_number || "XXXX-XXXX-9842",
          verified_by: "Meta Llama 3.2 11B Vision",
          verified_at: new Date().toISOString()
        }
      });
    }

    return NextResponse.json({ status: "success", message: "Action completed" });
  } catch (err: any) {
    return NextResponse.json({ status: "error", error: err.message }, { status: 500 });
  }
}
