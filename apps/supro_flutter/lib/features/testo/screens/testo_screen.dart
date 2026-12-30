import 'dart:convert';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/env.dart';
import '../../teacho/screens/teacho_player_sheet.dart';
import '../../teacho/widgets/edu_youtube_player_sheet.dart';
import '../widgets/testo_cbt_modals.dart';

class TestoScreen extends StatefulWidget {
  const TestoScreen({super.key});

  @override
  State<TestoScreen> createState() => _TestoScreenState();
}

class _TestoScreenState extends State<TestoScreen> with WidgetsBindingObserver {
  // 'hub' | 'exam' | 'result'
  String viewMode = 'hub';

  // Hub
  List<Map<String, dynamic>> sections = [];
  bool isLoading = true;
  String searchQuery = '';
  bool isSyllabusMode = false;
  int selectedCourseIndex = 0;

  final List<Map<String, dynamic>> syllabusCourses = [
    {
      'id': 'class_6_8_middle',
      'title': 'Class 6–8 (Middle School Nano-Curriculum)',
      'sub': 'Days 1–57: Maths, Science & Tamil Nano-Units with 1-Tap CBT',
      'units': [
        {
          'subject': 'Mathematics (கணிதம் — Days 1–18)',
          'title': 'Unit 1: BODMAS, HCF/LCM, Statistics & Geometry Nano-Topics',
          'topics': [
            {'title': 'Day 1: BODMAS Brackets Hierarchy (), {}, []', 'law': 'Innermost () -> {} -> Outer []'},
            {'title': 'Day 2: BODMAS Division & Multiplication Precedence', 'law': 'Equal Priority: Evaluate Left-to-Right'},
            {'title': 'Day 3: BODMAS Addition & Subtraction Precedence', 'law': 'Equal Priority: Evaluate Left-to-Right'},
            {'title': 'Day 4: HCF Prime Factorization Tree Method', 'law': 'Product of lowest powers of common prime factors'},
            {'title': 'Day 5: HCF Euclid Division / Long Division', 'law': 'a = bq + r until remainder r = 0'},
            {'title': 'Day 6: LCM Common Division Method', 'law': 'Product of all divisors & undivided remainders'},
            {'title': 'Day 7: HCF × LCM = a × b Core Identity', 'law': 'Number₁ × Number₂ = HCF(a,b) × LCM(a,b)'},
            {'title': 'Day 8: HCF & LCM Word Problems (Bells & Tiles)', 'law': 'HCF for tile size; LCM for bell intervals'},
            {'title': 'Day 9: Arithmetic Mean: Raw Data Average', 'law': 'Mean x̄ = (Σ x) / N'},
            {'title': 'Day 10: Median: Middle Term for ODD Dataset', 'law': 'Median = [(n + 1)/2]ᵗʰ sorted term'},
            {'title': 'Day 11: Median: Middle Average for EVEN Dataset', 'law': 'Median = Average of (n/2)ᵗʰ & (n/2+1)ᵗʰ'},
            {'title': 'Day 12: Mode: Peak Frequency Detection', 'law': 'Mode = Most frequent observation'},
            {'title': 'Day 13: Range & Coefficient of Range', 'law': 'Range = Largest - Smallest | Coeff = (L-S)/(L+S)'},
            {'title': 'Day 14: Empirical Relation: Mode, Median & Mean', 'law': 'Mode ≈ 3(Median) - 2(Mean)'},
            {'title': 'Day 15: Pythagoras Theorem: Hypotenuse Formula', 'law': 'c² = a² + b² (c = √(a² + b²))'},
            {'title': 'Day 16: Pythagorean Triplets (3-4-5, 5-12-13)', 'law': '(2m, m² - 1, m² + 1)'},
            {'title': 'Day 17: Circle Circumference Formula (2πr)', 'law': 'Circumference = 2 × (22/7) × r'},
            {'title': 'Day 18: Circle Area Formula (πr²)', 'law': 'Area = (22/7) × r²'}
          ]
        },
        {
          'subject': 'Science (அறிவியல் — Days 19–40)',
          'title': 'Unit 2: Physics, Chemistry & Biology Nano-Units',
          'topics': [
            {'title': 'Day 19: Speed, Velocity & Acceleration', 'law': 'Speed = Distance/Time | a = (v - u)/t'},
            {'title': 'Day 20: Fluid Pressure P = F/A & Liquid Depth P = ρgh', 'law': 'Pressure = Force/Area (Pa) | Liquid P = hρg'},
            {'title': 'Day 21: Newton 1st Law: Inertia of Rest & Motion', 'law': 'Objects resist change in motion (Inertia)'},
            {'title': 'Day 22: Newton 2nd Law: Force Formula F = ma', 'law': 'F = ma = (mv - mu)/t | Impulse J = F × Δt'},
            {'title': 'Day 23: Newton 3rd Law: Action & Reaction Pairs', 'law': 'F₁₂ = -F₂₁ (Equal & Opposite Action-Reaction)'},
            {'title': 'Day 24: Ohm\'s Law: V = IR & Resistance', 'law': 'V = IR | Current is proportional to Voltage'},
            {'title': 'Day 25: Resistors in Series: R_s = R₁ + R₂ + R₃', 'law': 'Same Current; Resistances add up directly'},
            {'title': 'Day 26: Resistors in Parallel: 1/R_p = 1/R₁ + 1/R₂', 'law': 'Same Voltage; Reciprocals add up'},
            {'title': 'Day 27: Acids, Bases & Litmus Indicators', 'law': 'Acids: Blue -> Red | Bases: Red -> Blue'},
            {'title': 'Day 28: Neutralization: Acid + Base -> Salt + Water', 'law': 'HCl + NaOH -> NaCl + H₂O + Heat'},
            {'title': 'Day 29: pH Scale: 0 to 14 Acidity & Basicity', 'law': 'pH = -log₁₀[H⁺] | <7 Acid | 7 Neutral | >7 Base'},
            {'title': 'Day 30: Atomic Structure: Protons, Neutrons, Electrons', 'law': 'Atomic No Z = Protons | Mass No A = Z + Neutrons'},
            {'title': 'Day 31: Photosynthesis: Light Reaction in Thylakoids', 'law': 'Photolysis: 2H₂O + Light -> O₂ + ATP + NADPH'},
            {'title': 'Day 32: Photosynthesis: Dark Reaction Calvin Cycle', 'law': 'RuBisCO fixes CO₂ + ATP + NADPH -> Glucose'},
            {'title': 'Day 33: Human Heart: SA Node Natural Pacemaker', 'law': 'Sinoatrial node generates 72 electrical pulses/min'},
            {'title': 'Day 34: Human Heart: Double Circulation Flow', 'law': 'Pulmonary (Lungs) + Systemic (Body)'},
            {'title': 'Day 35: Nephron: Glomerular Ultrafiltration', 'law': 'Bowman\'s capsule filters 180 L/day at high pressure'},
            {'title': 'Day 36: Nephron: Selective Reabsorption in Henle Loop', 'law': 'Reabsorbs 99% water, glucose and amino acids'},
            {'title': 'Day 37: Human Brain: Cerebrum Cognitive Functions', 'law': 'Cerebrum governs logic, thought and memory'},
            {'title': 'Day 38: Human Brain: Cerebellum Body Equilibrium', 'law': 'Cerebellum coordinates posture and balance'},
            {'title': 'Day 39: Plant Hormones: Auxin & Phototropism', 'law': 'Auxin elongates shaded cells -> Bends to light'},
            {'title': 'Day 40: Plant Hormones: Ethylene & Fruit Ripening', 'law': 'Gaseous hormone converts starch to fruit sugar'}
          ]
        },
        {
          'subject': 'Tamil (தமிழ் — Days 41–57)',
          'title': 'Unit 3: தமிழ் எழுத்து, காலம் & தொகைநிலைத் தொடர்கள்',
          'topics': [
            {'title': 'Day 41: உயிர் எழுத்துகள் 5 குறில் எழுத்துகள்', 'law': 'அ, இ, உ, எ, ஒ — 1 மாத்திரை கால அளவு'},
            {'title': 'Day 42: உயிர் எழுத்துகள் 7 நெடில் எழுத்துகள்', 'law': 'ஆ, ஈ, ஊ, ஏ, ஐ, ஓ, ஔ — 2 மாத்திரை கால அளவு'},
            {'title': 'Day 43: வல்லின மெய் எழுத்துகள் (க், ச், ட், த், ப், ற்)', 'law': 'கசடதபற — வன்மையான ஓசை (½ மாத்திரை)'},
            {'title': 'Day 44: மெல்லின மெய் எழுத்துகள் (ங், ஞ், ண், ந், ம், ன்)', 'law': 'ஙஞணநமன — மெல்லிய மூக்கொலி (½ மாத்திரை)'},
            {'title': 'Day 45: இடையின மெய் எழுத்துகள் (ய், ர், ல், வ், ழ், ள்)', 'law': 'யரலவழள — இடைப்பட்ட ஓசை (½ மாத்திரை)'},
            {'title': 'Day 46: ஆய்த எழுத்து (ஃ) நடுநிலை பயன்பாட்டு விதிகள்', 'law': 'எஃகு, அஃது — சொல்லின் இடையில் மட்டுமே வரும்'},
            {'title': 'Day 47: திணை பாகுபாடு: உயர்திணை vs அஃறிணை', 'law': 'மனிதர் உயர்திணை; பறவை, விலங்கு, பொருட்கள் அஃறிணை'},
            {'title': 'Day 48: ஐம்பால் பாகுபாடு (ஆண், பெண், பலர், ஒன்று, பல)', 'law': 'உயர்திணை 3 பால்; அஃறிணை 2 பால்'},
            {'title': 'Day 49: முக்காலம்: இறந்த கால இடைநிலைகள் (த், ட், ற், இன்)', 'law': 'செய்தான் (த்), உண்டான் (ட்), பாடினான் (இன்)'},
            {'title': 'Day 50: முக்காலம்: நிகழ்கால இடைநிலைகள் (கிறு, கின்று, ஆநின்று)', 'law': 'செய்கிறான் (கிறு), உண்கின்றான் (கின்று)'},
            {'title': 'Day 51: முக்காலம்: எதிர்கால இடைநிலைகள் (ப், வ்)', 'law': 'படிப்பான் (ப்), வருவான் (வ்)'},
            {'title': 'Day 52: வேற்றுமைத் தொகை: ஐ, ஆல், கு, இன், அது, கண்', 'law': 'பால் குடித்தான் = பாலைக் குடித்தான் (ஐ மறைந்தது)'},
            {'title': 'Day 53: வினைத்தொகை: ஊறுகாய் முக்காலம் மறைதல்', 'law': 'ஊறிய, ஊறுகின்ற, ஊறும் காய் (காலம் கரந்தது)'},
            {'title': 'Day 54: பண்புத்தொகை: செந்தாமரை மை விகுதி மறைதல்', 'law': 'செம்மையாகிய தாமரை | வெண்ணிலவு'},
            {'title': 'Day 55: உவமைத்தொகை & உம்மைத்தொகை', 'law': 'மலர்விழி (போல) | தாய் தந்தை (உம் மறைந்தது)'},
            {'title': 'Day 56: வல்லினம் மிகும் இடங்கள்: அந்த, இந்த சுட்டு', 'law': 'அந்த + காடு = அந்தக்காடு | இந்த + பையன் = இந்தப்பையன்'},
            {'title': 'Day 57: வல்லினம் மிகா இடங்கள்: வினைத்தொகை & அது, இது', 'law': 'குடி தண்ணீர் (மிகாது) | அது சென்றது (மிகாது)'}
          ]
        }
      ]
    },
    {
      'id': 'class_10_tn',
      'title': 'Class 10 (SSLC 10th)',
      'sub': 'Science (Bio/Phy/Chem), Maths, Tamil, English, Social',
      'units': [
        {
          'subject': 'Biology (உயிரியல்)',
          'title': 'Unit 3: Life Processes & Genetics (வாழ்க்கைச் செயல்கள்)',
          'topics': [
            {'title': 'Photosynthesis & Plant Physiology (ஒளிச்சேர்க்கை)', 'law': '6CO₂ + 6H₂O + Sunlight -> C₆H₁₂O₆ + 6O₂ (Light & Dark Reactions)'},
            {'title': 'Human Heart & Double Circulation (மனித இதயம்)', 'law': '4 Chambers, Tricuspid/Bicuspid Valves, BP = 120/80 mmHg'},
            {'title': 'Nephron & Excretory System (நெஃப்ரான் கழிவுநீக்கம்)', 'law': 'Glomerular Ultrafiltration & Selective Tubular Reabsorption'},
            {'title': 'Human Brain & Reflex Action (மனித மூளை)', 'law': 'Cerebrum, Cerebellum, Medulla & Reflex Arc Action'},
            {'title': 'Plant Hormones (தாவர ஹார்மோன்கள் - ஆக்சின், எத்திலீன்)', 'law': 'Auxin = Shoot Growth | Cytokinin = Cell Division | Ethylene = Ripening'},
            {'title': "Mendel's Laws of Inheritance (மெண்டலின் மரபியல்)", 'law': 'Monohybrid Cross 3:1 | Dihybrid Cross 9:3:3:1'},
            {'title': 'DNA Structure - Watson & Crick Model (DNA இரட்டைச் சுருள்)', 'law': 'Double Helix with A=T and G≡C Complementary Base Pairs'}
          ]
        },
        {
          'subject': 'Physics (இயற்பியல்)',
          'title': 'Unit 1: Laws of Motion, Optics & Electricity',
          'topics': [
            {'title': "Newton's Laws of Motion (நியூட்டனின் இயக்க விதிகள்)", 'law': 'F = ma | Momentum p = mv | Recoil v = -(m/M)u'},
            {'title': 'Optics & Lens Formula (ஒளியியல் & லென்ஸ் சூத்திரம்)', 'law': '1/v - 1/u = 1/f | Power of Lens P = 1/f(m) Dioptre'},
            {'title': "Electricity & Ohm's Law (மின்னியல் & ஓம் விதி)", 'law': 'V = IR | Series R_s = R₁ + R₂ | Joule Heat H = I²Rt'},
            {'title': 'Nuclear Physics & Radioactivity (அணுக்கரு இயற்பியல்)', 'law': 'E = mc² | Nuclear Fission & Fusion Energy'}
          ]
        },
        {
          'subject': 'Chemistry (வேதியியல்)',
          'title': 'Unit 2: Atoms, Solutions & Carbon Compounds',
          'topics': [
            {'title': 'Mole Concept & Avogadro Number (மோல் தத்துவம்)', 'law': 'Mole n = Mass / Molar Mass | N_A = 6.023 × 10²³'},
            {'title': 'pH Scale & Acid-Base Indicators (pH அளவீடு)', 'law': 'pH = -log₁₀[H⁺] | Acidic < 7 | Neutral = 7 | Basic > 7'},
            {'title': 'Carbon Compounds & Esterification (கார்பன் சேர்மங்கள்)', 'law': 'CH₃COOH + C₂H₅OH -> CH₃COOC₂H₅ (Ester) + H₂O'}
          ]
        },
        {
          'subject': 'Mathematics (கணிதம்)',
          'title': 'Unit 1: Numbers, Algebra, Geometry & Trigonometry',
          'topics': [
            {'title': "Euclid's Division Lemma (யூக்ளிட் வகுத்தல் வழிமுறை)", 'law': 'a = bq + r (0 ≤ r < b) for HCF Algorithm'},
            {'title': 'Arithmetic Progression AP (கூட்டுத்தொடர் AP)', 'law': 't_n = a + (n - 1)d | S_n = n/2 [2a + (n - 1)d]'},
            {'title': 'Geometric Progression GP (பெருக்குத்தொடர் GP)', 'law': 't_n = a rⁿ⁻¹ | S_n = a(rⁿ - 1)/(r - 1)'},
            {'title': 'Quadratic Nature of Roots (இருபடிச் சமன்பாடுகள்)', 'law': 'D = b² - 4ac | x = [-b ± √(b² - 4ac)] / (2a)'},
            {'title': 'Thales Theorem & BPT (தேல்ஸ் தேற்றம்)', 'law': 'AD/DB = AE/EC in triangle with parallel line'},
            {'title': 'Trigonometric Identities (முக்கோணவியல்)', 'law': 'sin²θ + cos²θ = 1 | 1 + tan²θ = sec²θ'}
          ]
        },
        {
          'subject': 'Tamil (தமிழ்)',
          'title': 'இயல் 1 முதல் 5: செய்யுள், உரைநடை & இலக்கணம்',
          'topics': [
            {'title': 'அன்னை மொழியே (பாவலேறு பெருஞ்சித்திரனார்)', 'law': 'கணிச்சாறு: நறுங்கனியே செந்தமிழே வாழ்த்துப் பாடல்'},
            {'title': 'காற்றே வா (மகாகவி பாரதியார் வசன கவிதை)', 'law': 'மகரந்தத் தூளைச் சுமந்து வரும் தென்றல் காற்று'},
            {'title': 'முல்லைப்பாட்டு (நப்பூதனார் சங்க இலக்கியம்)', 'law': 'பத்துப்பாட்டு: முல்லை நில உரிப்பொருள் & விரிச்சி கேட்டல்'},
            {'title': 'தொகைநிலைத் தொடர்கள் (6 வகைகள்)', 'law': 'வேற்றுமை, வினை, பண்பு, உவமை, உம்மை, அன்மொழித்தொகை'},
            {'title': 'தொகாநிலைத் தொடர்கள் (9 வகைகள்)', 'law': 'எழுவாய், விளி, வினைமுற்று, பெயரெச்ச, வினையெச்சத் தொடர்'},
            {'title': 'வழு, வழாநிலை & வழுவமைதி (இலக்கணம்)', 'law': 'திணை, பால், இடம், கால, மரபு வழுவமைதி 5 வகை'}
          ]
        }
      ]
    },
    {
      'id': 'class_12_tn',
      'title': 'Class 12 Board Exam',
      'sub': 'Maths, Physics, Chem, Bio, CS, Commerce, Accounts, Tamil',
      'units': [
        {
          'subject': 'Physics (இயற்பியல்)',
          'title': 'Unit 1: Electrostatics',
          'topics': [
            {'title': "Coulomb's Law & Vector Form", 'law': "F = (1 / 4πε₀) · (q₁q₂ / r²)"},
            {'title': 'Electric Flux & Gauss Theorem', 'law': '∮ E · dA = Q_enclosed / ε₀'},
            {'title': 'Capacitance & Dielectric Energy', 'law': 'U = 1/2 CV²'}
          ]
        },
        {
          'subject': 'Mathematics (கணிதம்)',
          'title': 'Unit 1: Applications of Matrices & Determinants',
          'topics': [
            {'title': 'Inverse of Non-Singular Matrix', 'law': 'A⁻¹ = (1 / |A|) · adj(A)'},
            {'title': "Cramer's Rule & Rank Analysis", 'law': 'x = Δx / Δ, y = Δy / Δ'},
            {'title': 'Orthogonal Transformations', 'law': 'A · Aᵀ = I'}
          ]
        },
        {
          'subject': 'Chemistry (வேதியியல்)',
          'title': 'Unit 1: Metallurgy & Extraction',
          'topics': [
            {'title': 'Froth Flotation & Leaching', 'law': 'Mineral separation via Pine Oil & NaCN'},
            {'title': 'Ellingham Diagram & Thermodynamic Free Energy', 'law': 'ΔG° = ΔH° - TΔS°'},
            {'title': 'Zone Refining & Van Arkel Method', 'law': 'Vapour phase refining for Ultra-pure metals'}
          ]
        }
      ]
    },
    {
      'id': 'neet_ug_2026',
      'title': 'NEET UG 2027 (NMC 50 Units Official)',
      'sub': 'Physics (20 Units), Chemistry (20 Units), Biology (10 Units)',
      'units': [
        {
          'subject': 'Physics (இயற்பியல் — NMC Official)',
          'title': 'Unit 1–4: Mechanics, Electrodynamics & Optics',
          'topics': [
            {'title': 'Newton Laws of Motion & Friction', 'law': 'F = ma | Limiting Friction f_s ≤ μ_s N'},
            {'title': 'Work-Energy Theorem & Power', 'law': 'W_net = ΔK = 1/2 m(v² - u²) | Power P = F · v'},
            {'title': 'Electrostatics & Coulomb Law', 'law': 'F = (1/4πε₀)(q₁q₂/r²) | Flux Φ = Q_enc / ε₀'},
            {'title': 'Optics: Lens Maker Formula', 'law': '1/f = (μ - 1)(1/R₁ - 1/R₂) | Power P = 1/f(m)'},
            {'title': 'Photoelectric Effect & Photons', 'law': 'K_max = hν - Φ = eV₀ | Einstein Equation'}
          ]
        },
        {
          'subject': 'Chemistry (வேதியியல் — NMC Official)',
          'title': 'Unit 5–8: Physical, Inorganic & Organic Chemistry',
          'topics': [
            {'title': 'Thermodynamics & Gibbs Free Energy', 'law': 'ΔG° = ΔH° - TΔS° | Spontaneous when ΔG < 0'},
            {'title': 'Chemical Kinetics: Rate Law & Arrhenius', 'law': 'k = A exp(-E_a / RT) | First Order t₁/₂ = 0.693/k'},
            {'title': 'Coordination Compounds: CFT Splitting', 'law': 'Octahedral Δ_o splitting | μ = √[n(n+2)] BM'},
            {'title': 'Organic Mechanisms: SN1 vs SN2 Walden Inversion', 'law': 'SN2 concerted 1-step | SN1 carbocation 2-step'}
          ]
        },
        {
          'subject': 'Botany & Zoology (உயிரியல் — NMC Official)',
          'title': 'Unit 9–10: Genetics, Molecular Biology & Human Physiology',
          'topics': [
            {'title': 'Mendelian Dihybrid Cross & Law of Segregation', 'law': 'Phenotypic Ratio 9:3:3:1 | Independent Assortment'},
            {'title': 'DNA Replication Semi-Conservative Model', 'law': 'Meselson-Stahl Proof & DNA Polymerase III 5\'->3\''},
            {'title': 'Lac Operon & Gene Regulation', 'law': 'Repressor binds operator in absence of allolactose inducer'},
            {'title': 'Human Heart & Double Circulation', 'law': 'SA Node pacemaker -> AV Node -> Bundle of His -> Purkinje'},
            {'title': 'Nephron Ultrafiltration & Henle Loop Countercurrent', 'law': 'GFR = 125 mL/min (180 L/day) | 99% Reabsorption'}
          ]
        }
      ]
    },
    {
      'id': 'tnpsc_group_1_2_4',
      'title': 'TNPSC Group 1, 2, 4 & VAO (Govt 2027 Scheme)',
      'sub': 'Mandatory Tamil (100 Qs) + General Studies Units 1–10 (100 Qs)',
      'units': [
        {
          'subject': 'Mandatory Tamil (பொதுத்தமிழ் — 100 வினாக்கள்)',
          'title': 'பகுதி அ, ஆ & இ: இலக்கணம், இலக்கியம் & தமிழறிஞர்கள்',
          'topics': [
            {'title': 'பகுதி அ: தமிழ் இலக்கணம் — வேற்றுமை & தொகைநிலைத் தொடர்கள்', 'law': 'வேற்றுமை, வினை, பண்பு, உவமை, உம்மைத்தொகை'},
            {'title': 'பகுதி அ: வல்லினம் மிகும் & மிகா இடங்கள்', 'law': 'அந்த, இந்த, எந்த சுட்டுப் பின் மிகும்; வினைத்தொகை மிகாது'},
            {'title': 'பகுதி ஆ: திருக்குறள் — அறத்துப்பால் & பொருட்பால்', 'law': '133 அதிகாரங்கள், 1330 குறள்கள், பரிமேலழகர் உரை'},
            {'title': 'பகுதி ஆ: சங்க இலக்கியம் — எட்டுத்தொகை & பத்துப்பாட்டு', 'law': 'நற்றிணை, குறுந்தொகை, ஐங்குறுநூறு, பதிற்றுப்பத்து'},
            {'title': 'பகுதி இ: பாரதியார், பாரதிதாசன் & நாமக்கல் கவிஞர்', 'law': 'பாட்டுக்கொரு புலவன் பாரதி | புரட்சிக்கவிஞர் பாரதிதாசன்'},
            {'title': 'பகுதி இ: தந்தை பெரியார் & பேரறிஞர் அண்ணா தமிழ்த்தொண்டு', 'law': 'சுயமரியாதை இயக்கம் 1925 | குடியரசு, விடுதலை இதழ்கள்'}
          ]
        },
        {
          'subject': 'General Studies Units 1–7 (பொது அறிவு அலகுகள் 1–7)',
          'title': 'அலகு 1 முதல் 7: அறிவியல், புவியியல், வரலாறு, இந்திய அரசியல் & பொருளாதாரம்',
          'topics': [
            {'title': 'அலகு 1: பொது அறிவியல் — இயக்க விதிகள், தனிமங்கள் & ஊட்டச்சத்து', 'law': 'விசை F = ma | ரத்த pH = 7.4 | விட்டமின் குறைபாடுகள்'},
            {'title': 'அலகு 3: இந்தியப் புவியியல் — பருவமழை, ஆறுகள் & காடுகள்', 'law': 'தென்மேற்கு & வடகிழக்கு பருவக்காற்று | தீபகற்ப ஆறுகள்'},
            {'title': 'அலகு 4: இந்திய வரலாறு — சிந்து சமவெளி, குப்தர், முகலாயர் & மராத்தியர்', 'law': 'ஹரப்பா 1921 | மகதப் பேரரசு | விஜயநகரப் பேரரசு'},
            {'title': 'அலகு 5: இந்திய அரசியலமைப்பு — முகப்புரை, அடிப்படை உரிமைகள் (14–32)', 'law': 'சரத்து 32 அரசியலமைப்பு பரிகார உரிமை | 42வது திருத்தம் 1976'},
            {'title': 'அலகு 6: இந்தியப் பொருளாதாரம் — ஐந்தாண்டுத் திட்டங்கள், நிதி ஆயோக் & GST', 'law': 'NITI Aayog 2015 | GST ஜூலை 1, 2017 (சரத்து 279A)'},
            {'title': 'அலகு 7: இந்திய தேசிய இயக்கம் — 1857 புரட்சி, காந்திய சகாப்தம் & தமிழக தலைவர்கள்', 'law': 'வேலூர் புரட்சி 1806 | வ.உ.சி சுதேசிக் கப்பல் | பாரதியார்'}
          ]
        },
        {
          'subject': 'Units 8, 9 & 10 (அலகுகள் 8, 9 & 10)',
          'title': 'அலகு 8: தமிழ் மரபு, அலகு 9: வளர்ச்சி நிர்வாகம், அலகு 10: திறனறிவும் மனக்கணக்கும்',
          'topics': [
            {'title': 'அலகு 8: தொல்லியல் கண்டுபிடிப்புகள் (கீழடி, சிவகளை, ஆதிச்சநல்லூர்)', 'law': 'வைகை நதிக்கரை கீழடி நகர நாகரிகம் (கி.மு. 6ஆம் நூற்றாண்டு)'},
            {'title': 'அலகு 8: திருக்குறள் மதச்சார்பற்ற இலக்கியம் & சமூக நீதி இயக்கம்', 'law': 'நீதிக்கட்சி 1916 | வைக்கம் போராட்டம் 1924 | சுயமரியாதை'},
            {'title': 'அலகு 9: தமிழகத்தில் வளர்ச்சி நிர்வாகம் & e-Governance', 'law': 'மனித வள மேம்பாட்டுக் குறியீடு (HDI) | தமிழ்நாடு மின்னாளுகை'},
            {'title': 'அலகு 10: திறனறிவும் மனக்கணக்கும் (Aptitude — 25 Qs): HCF, LCM & சதவீதம்', 'law': 'HCF × LCM = x × y | லாபம் % = (லாபம்/அடக்க விலை) × 100'},
            {'title': 'அலகு 10: காலமும் வேலையும் (M₁D₁ = M₂D₂) & தனிவட்டி (SI = PNR/100)', 'law': 'SI = PNR/100 | CI = P(1 + R/100)ᴺ - P'}
          ]
        }
      ]
    },
    {
      'id': 'jee_main_adv',
      'title': 'JEE Main & Advanced Engineering',
      'sub': 'Mathematics (Calculus, Algebra), Physics (Mechanics), Chemistry (Physical/Organic)',
      'units': [
        {
          'subject': 'JEE Mathematics (கணிதம் — 216 Micro-Topics)',
          'title': 'Unit 1–4: Calculus, Vectors & Coordinate Geometry',
          'topics': [
            {'title': 'Functions, Domain & Range', 'law': 'f(x) bijective, composite (g o f)(x) and inverse f⁻¹(x)'},
            {'title': 'Limits, Continuity & Differentiability', 'law': 'L\'Hospital Rule: lim f(x)/g(x) = lim f\'(x)/g\'(x)'},
            {'title': 'Definite Integration & Properties', 'law': 'King Property: ∫[a to b] f(x)dx = ∫[a to b] f(a+b-x)dx'},
            {'title': 'Differential Equations & Integrating Factor', 'law': 'dy/dx + Py = Q -> IF = e^(∫ P dx)'},
            {'title': 'Vectors & 3D Straight Line / Plane Equations', 'law': 'Dot a·b = |a||b|cosθ | Cross a×b = |a||b|sinθ n̂'}
          ]
        },
        {
          'subject': 'JEE Physics (இயற்பியல் — 295 Micro-Topics)',
          'title': 'Unit 5–8: Mechanics, Electromagnetism & Modern Physics',
          'topics': [
            {'title': 'Rotational Dynamics & Moment of Inertia', 'law': 'Parallel Axis: I = I_cm + Md² | Torque τ = Iα'},
            {'title': 'Simple Harmonic Motion & LC Oscillations', 'law': 'd²x/dt² + ω²x = 0 | T = 2π√(m/k) | ω = 1/√(LC)'},
            {'title': 'Electromagnetic Induction & Faraday-Lenz Law', 'law': 'EMF ε = -dΦ/dt = -L(dI/dt) | Mutual M = k√(L₁L₂)'},
            {'title': 'Wave Optics: Young Double Slit Fringe Width', 'law': 'β = λD/d | Path Diff Δx = d sinθ = nλ for Maxima'}
          ]
        },
        {
          'subject': 'JEE Chemistry (வேதியியல் — 453 Micro-Topics)',
          'title': 'Unit 9–12: Physical, Inorganic & Organic Synthesis',
          'topics': [
            {'title': 'Chemical Thermodynamics & Gibbs Free Energy', 'law': 'ΔG = ΔH - TΔS | ΔG° = -RT ln K_eq'},
            {'title': 'Electrochemistry & Nernst Equation', 'law': 'E_cell = E°_cell - (0.0591/n) log Q at 298K'},
            {'title': 'Organic Reaction Mechanisms (SN1, SN2, E1, E2)', 'law': 'SN2 inversion of configuration | SN1 carbocation racemate'},
            {'title': 'Aldol & Cannizzaro Named Reactions', 'law': 'Aldol with α-H enolate | Cannizzaro without α-H disproportionation'}
          ]
        }
      ]
    },
    {
      'id': 'upsc_civil_services',
      'title': 'UPSC Civil Services (IAS / IPS / IFS)',
      'sub': 'GS Paper I (Heritage/Geo), GS Paper II (Polity/IR), GS Paper III (Economy), GS Paper IV (Ethics), CSAT',
      'units': [
        {
          'subject': 'GS Paper I & II (வரலாறு, புவியியல், அரசியலமைப்பு)',
          'title': 'Unit 1–4: Heritage, Governance, Constitution & Social Justice',
          'topics': [
            {'title': 'Indian Heritage, Art & Culture (Temple Architecture)', 'law': 'Nagara, Dravida, Vesara styles & UNESCO World Heritage Sites'},
            {'title': 'Indian Constitution & Basic Structure Doctrine', 'law': 'Kesavananda Bharati 1973 | Judicial Review Article 13 & 32'},
            {'title': 'Parliamentary System vs Federal Structure (7th Schedule)', 'law': 'Union List (100), State List (61), Concurrent List (52)'},
            {'title': 'Statutory & Regulatory Bodies (Election Commission, CAG, UPSC)', 'law': 'Article 324 (ECI) | Article 148 (CAG) | Article 315 (UPSC)'}
          ]
        },
        {
          'subject': 'GS Paper III & IV (பொருளாதாரம், சுற்றுச்சூழல், அறவியல்)',
          'title': 'Unit 5–8: Economy, Environment, Security & Ethics',
          'topics': [
            {'title': 'Indian Economy & Inclusive Growth (GDP, Inflation, Banking)', 'law': 'Monetary Policy Committee (MPC) Repo Rate | Fiscal Deficit FRBM'},
            {'title': 'Biodiversity, Climate Change & COP Summits', 'law': 'UNFCCC Paris Agreement 1.5°C | National Action Plan on Climate Change'},
            {'title': 'Internal Security & Cyber Threats', 'law': 'Border Management | CERT-In | Digital Personal Data Protection Act'},
            {'title': 'Ethics, Integrity & Case Studies (Aptitude & Probity in Governance)', 'law': 'Nolan Principles of Public Life: Selflessness, Integrity, Objectivity'}
          ]
        }
      ]
    }
  ];

  // Course-Wise 365x8 Secure CBT Schedule State
  String _cbtTrack = 'class_10';
  String _cbtBoard = 'TNSB';
  int _cbtDay = 1;
  bool _loadingSchedule = true;
  List<Map<String, dynamic>> _cbtScheduleSlots = [];
  List<Map<String, dynamic>> _cbtCatalog = [];
  Map<String, dynamic> _cbtPattern = {};
  int _hubSubTab = 0; // 0 = 365x8 Secure CBT | 1 = Mock Tests | 2 = Syllabus 10-Q

  // Server-Authoritative Secure CBT Session State
  String _secureSessionToken = '';
  Map<String, dynamic>? _secureExamMeta;
  bool _isStrictSecureCbt = false;
  bool _cbtTamilLang = false;
  int _violationCount = 0;
  int _maxViolations = 3;
  bool _isSubmittingSecure = false;
  String _scratchText = '';
  Map<String, dynamic>? _secureResultPayload;

  // Exam State
  dynamic activeTest;
  List<dynamic> questions = [];
  int currentIdx = 0;
  Map<int, String> answers = {};
  Map<int, String> qStatus = {}; // 'NOT_VISITED' | 'NOT_ANSWERED' | 'ANSWERED' | 'REVIEW' | 'ANSWERED_REVIEW'
  final Map<int, int> _qTimesMs = {};
  final Map<int, bool> _changedFlags = {};
  int _qEnteredAtMs = 0;
  int timeLeft = 30 * 60;
  Timer? examTimer;

  // Results State
  int score = 0;
  int _streakDays = 1;
  int _coinBalance = 50;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadLocalStats();
    _loadCourseCbtSchedule();
    _fetchTests();
  }

  Future<void> _loadLocalStats() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      _streakDays = prefs.getInt('supro_testo_streak') ?? 1;
      _coinBalance = prefs.getInt('supro_testo_coins') ?? 50;
      _cbtTrack = prefs.getString('supro_edu_track') ?? 'class_10';
      _cbtBoard = prefs.getString('supro_edu_board') ?? 'TNSB';
      _cbtTamilLang = prefs.getString('supro_lang') == 'ta';
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (viewMode == 'exam' &&
        _isStrictSecureCbt &&
        (state == AppLifecycleState.paused || state == AppLifecycleState.inactive)) {
      _reportMobileProctorViolation('app_backgrounded', state.name);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    examTimer?.cancel();
    super.dispose();
  }

  String get _apiBase => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  Future<void> _loadCourseCbtSchedule() async {
    setState(() => _loadingSchedule = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      final track = prefs.getString('supro_edu_track') ?? _cbtTrack;
      final board = prefs.getString('supro_edu_board') ?? _cbtBoard;
      final uri = Uri.parse(
        '$_apiBase/api/testo/schedule?track=${Uri.encodeComponent(track)}&board=${Uri.encodeComponent(board)}&day=$_cbtDay',
      );
      final res = await http.get(uri).timeout(const Duration(seconds: 7));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        if (!mounted) return;
        setState(() {
          _cbtTrack = data['track']?['key']?.toString() ?? track;
          _cbtBoard = data['board']?.toString() ?? board;
          _cbtPattern = (data['pattern'] as Map?)?.cast<String, dynamic>() ?? {};
          _cbtScheduleSlots = ((data['slots'] as List?) ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          if (data['catalog'] is List) {
            _cbtCatalog = (data['catalog'] as List)
                .map((e) => Map<String, dynamic>.from(e as Map))
                .toList();
          }
          _loadingSchedule = false;
        });
        return;
      }
    } catch (_) {}
    if (mounted) setState(() => _loadingSchedule = false);
  }

  Future<void> _launchSecureServerCbt(int day, int hour, String subject) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final prefs = await SharedPreferences.getInstance();
      final phone = prefs.getString('user_phone') ?? '';
      final name = prefs.getString('user_name') ?? 'AISOLOGY Scholar';
      final res = await http
          .post(
            Uri.parse('$_apiBase/api/testo/cbt/start'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'phone': phone,
              'userName': name,
              'track': _cbtTrack,
              'board': _cbtBoard,
              'dayNumber': day,
              'hourNumber': hour,
              'subject': subject,
            }),
          )
          .timeout(const Duration(seconds: 10));

      if (res.statusCode != 200) {
        throw Exception('Server CBT start returned ${res.statusCode}');
      }
      final payload = jsonDecode(res.body) as Map<String, dynamic>;
      final examMeta = Map<String, dynamic>.from(payload['exam'] as Map);
      final qList = ((payload['questions'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      if (!mounted || qList.isEmpty) return;

      final agreed = await TestoCbtDeclarationSheet.show(
        context,
        examMeta: examMeta,
        onWatchPreExamVideo: (examMeta['youtube_url'] ?? '').toString().trim().isNotEmpty
            ? () {
                EduYoutubePlayerSheet.show(
                  context,
                  videoUrlOrId: examMeta['youtube_url'].toString(),
                  title: (examMeta['exam_title'] ?? 'Exam Briefing').toString(),
                  subject: subject,
                  hourNumber: hour,
                  dayNumber: day,
                );
              }
            : null,
      );
      if (!agreed || !mounted) return;

      final initialStatus = <int, String>{};
      for (int i = 0; i < qList.length; i++) {
        initialStatus[i] = i == 0 ? 'NOT_ANSWERED' : 'NOT_VISITED';
      }

      final secMap = (examMeta['security'] as Map?)?.cast<String, dynamic>() ?? const {};
      final isStrict = examMeta['strict_cbt'] == true;
      final trackTabs = isStrict && (secMap['track_tab_switches'] ?? examMeta['track_tab_switches'] ?? true) != false;
      final enforceProctoring = isStrict && trackTabs;

      setState(() {
        _secureSessionToken = payload['session_token']?.toString() ?? '';
        _secureExamMeta = examMeta;
        _isStrictSecureCbt = enforceProctoring;
        _violationCount = 0;
        _maxViolations = enforceProctoring ? (int.tryParse('${examMeta['max_violations'] ?? 3}') ?? 3) : 0;
        _isSubmittingSecure = false;
        _secureResultPayload = null;
        activeTest = {'displayTitle': examMeta['exam_title'], 'subject': subject};
        questions = qList;
        currentIdx = 0;
        answers = {};
        _qTimesMs.clear();
        _changedFlags.clear();
        _qEnteredAtMs = DateTime.now().millisecondsSinceEpoch;
        qStatus = initialStatus;
        timeLeft = int.tryParse('${examMeta['duration_seconds'] ?? 1200}') ?? 1200;
        viewMode = 'exam';
      });

      examTimer?.cancel();
      examTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (timeLeft <= 1) {
          timer.cancel();
          _submitSecureExam(reason: 'timeout_auto_submit');
        } else if (mounted) {
          setState(() => timeLeft--);
        }
      });
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('Could not start CBT: $e')));
    }
  }

  Future<void> _reportMobileProctorViolation(String type, String detail) async {
    if (_secureSessionToken.isEmpty || _isSubmittingSecure) return;
    setState(() => _violationCount++);
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: const Color(0xFFE11D48),
          content: Text('🚨 Proctoring Violation $_violationCount/$_maxViolations logged ($type)!'),
        ),
      );
    }
    try {
      final res = await http
          .post(
            Uri.parse('$_apiBase/api/testo/cbt/violation'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'session_token': _secureSessionToken,
              'violation_type': type,
              'detail': detail,
            }),
          )
          .timeout(const Duration(seconds: 5));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        if (data['should_auto_submit'] == true || _violationCount >= _maxViolations) {
          await _submitSecureExam(reason: 'violation_auto_submit');
          return;
        }
      }
    } catch (_) {}
    if (_violationCount >= _maxViolations) {
      await _submitSecureExam(reason: 'violation_auto_submit');
    }
  }

  Map<String, dynamic> _buildResponsesPayload() {
    final out = <String, dynamic>{};
    for (int i = 0; i < questions.length; i++) {
      out['$i'] = {
        'answer': answers[i] ?? '',
        'status': qStatus[i] ?? 'NOT_VISITED',
        'time_ms': _qTimesMs[i] ?? 12000,
        'changed': _changedFlags[i] ?? false,
      };
    }
    return out;
  }

  Future<void> _submitSecureExam({String reason = 'user_submit'}) async {
    if (_isSubmittingSecure) return;
    _isSubmittingSecure = true;
    _recordCurrentQuestionTime();
    examTimer?.cancel();

    try {
      final res = await http
          .post(
            Uri.parse('$_apiBase/api/testo/cbt/submit'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'session_token': _secureSessionToken,
              'responses': _buildResponsesPayload(),
              'reason': reason,
            }),
          )
          .timeout(const Duration(seconds: 12));
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      final summary = (data['score_summary'] as Map?)?.cast<String, dynamic>() ?? {};
      final revList = (data['review'] as List?) ?? [];

      if (mounted) {
        setState(() {
          _secureResultPayload = data;
          score = (num.tryParse('${summary['correct_count'] ?? 0}') ?? 0).toInt();
          questions = revList;
          _streakDays += 1;
          _coinBalance += 20 + (score * 5);
          viewMode = 'result';
        });
      }
      final prefs = await SharedPreferences.getInstance();
      await prefs.setInt('supro_testo_streak', _streakDays);
      await prefs.setInt('supro_testo_coins', _coinBalance);
    } catch (e) {
      _isSubmittingSecure = false;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Submit failed: $e')));
      }
    }
  }

  Future<void> _fetchTests() async {
    try {
      List<dynamic> response = [];
      try {
        final res = await http.get(Uri.parse('${AppEnv.apiUrl}/api/testo/tests')).timeout(const Duration(seconds: 4));
        if (res.statusCode == 200) {
          response = jsonDecode(res.body);
        }
      } catch (_) {}

      Map<String, List<dynamic>> groups = {};

      for (var item in response) {
        dynamic ai = item['additional_info'];
        if (ai is String) {
          try { ai = jsonDecode(ai); } catch (_) {}
        }

        if (ai != null && ai['questions'] != null && (ai['questions'] as List).isNotEmpty) {
          String title = item['title_name'] ?? '';
          String courseName = 'General Tests';
          String testName = title;

          if (title.contains(':')) {
            var parts = title.split(':');
            courseName = parts[0].trim();
            testName = parts.sublist(1).join(':').trim();
          }

          item['displayTitle'] = testName;
          item['questionCount'] = (ai['questions'] as List).length;

          if (!groups.containsKey(courseName)) {
            groups[courseName] = [];
          }
          groups[courseName]!.add(item);
        }
      }

      List<Map<String, dynamic>> formattedSections = groups.entries.map((e) => {
        'title': e.key,
        'data': e.value
      }).toList();

      setState(() {
        sections = formattedSections;
        isLoading = false;
      });
    } catch (e) {
      print('Error fetching tests: $e');
      setState(() {
        isLoading = false;
      });
    }
  }

  void _startExam(dynamic test) {
    dynamic ai = test['additional_info'];
    if (ai is String) {
      try { ai = jsonDecode(ai); } catch (e) {}
    }

    List<dynamic> qs = [];
    if (ai != null && ai['questions'] is List) {
      qs = ai['questions'];
    }

    if (qs.isEmpty) {
      qs = [
        {
          'question': 'Sample Question 1: What is the primary function of chlorophyll in plants?',
          'options': ['Photosynthesis', 'Transpiration', 'Respiration', 'Absorption'],
          'correct_answer': 'Photosynthesis',
          'explanation': 'Chlorophyll absorbs light energy for photosynthesis.'
        }
      ];
    }

    Map<int, String> initialStatus = {};
    for (int i = 0; i < qs.length; i++) {
      initialStatus[i] = i == 0 ? 'NOT_ANSWERED' : 'NOT_VISITED';
    }

    setState(() {
      _secureSessionToken = '';
      _secureExamMeta = null;
      _isStrictSecureCbt = false;
      _violationCount = 0;
      _secureResultPayload = null;
      activeTest = test;
      questions = qs;
      currentIdx = 0;
      answers = {};
      _qTimesMs.clear();
      _changedFlags.clear();
      _qEnteredAtMs = DateTime.now().millisecondsSinceEpoch;
      qStatus = initialStatus;
      timeLeft = qs.length * 60;
      viewMode = 'exam';
    });

    examTimer?.cancel();
    examTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (timeLeft <= 1) {
        timer.cancel();
        _submitExam();
      } else {
        setState(() {
          timeLeft--;
        });
      }
    });
  }

  void _recordCurrentQuestionTime() {
    final now = DateTime.now().millisecondsSinceEpoch;
    if (_qEnteredAtMs > 0) {
      _qTimesMs[currentIdx] = (_qTimesMs[currentIdx] ?? 0) + (now - _qEnteredAtMs).clamp(200, 600000);
    }
    _qEnteredAtMs = now;
  }

  void _submitExam() async {
    if (_secureSessionToken.isNotEmpty) {
      await _submitSecureExam(reason: 'user_submit');
      return;
    }
    _recordCurrentQuestionTime();
    examTimer?.cancel();
    int calculatedScore = 0;
    final detailedAnswers = <Map<String, dynamic>>[];
    for (int i = 0; i < questions.length; i++) {
      final q = questions[i];
      final uAns = answers[i];
      final cAns = q['correct_answer'] ?? q['correct_option'] ?? q['correctAnswer'] ?? q['answer'];
      final isRight = uAns != null && cAns != null && (uAns.toString().trim().toLowerCase() == cAns.toString().trim().toLowerCase() || uAns.toString().startsWith('$cAns)'));
      if (isRight) calculatedScore++;
      detailedAnswers.add({
        'question_id': (q['id'] ?? q['question_uid'] ?? 'testo_q_$i').toString(),
        'subject': (q['subject'] ?? activeTest?['subject'] ?? 'General').toString(),
        'picked_option': uAns?.toString() ?? '',
        'correct_option': cAns?.toString() ?? '',
        'time_spent_ms': _qTimesMs[i] ?? 12000,
        'changed_answer': _changedFlags[i] ?? false,
        'question_text': (q['question'] ?? q['question_text'] ?? '').toString(),
        'explanation': (q['explanation'] ?? q['explanation_ta'] ?? '').toString(),
        'book_source_ref': (q['book_source_ref'] ?? '').toString(),
      });
    }

    final totalQs = questions.length;
    final acc = totalQs > 0 ? ((calculatedScore / totalQs) * 100) : 0.0;
    final earned = 10 + (calculatedScore * 5);

    setState(() {
      score = calculatedScore;
      _streakDays += 1;
      _coinBalance += earned;
      viewMode = 'result';
    });

    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt('supro_testo_streak', _streakDays);
    await prefs.setInt('supro_testo_coins', _coinBalance);
    final phone = prefs.getString('user_phone') ?? 'anonymous';
    final name = prefs.getString('user_name') ?? 'Student';

    unawaited(
      http.post(
        Uri.parse('${AppEnv.apiUrl}/api/tuto/test/submit'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'user_phone': phone,
          'user_name': name,
          'test_title': (activeTest?['displayTitle'] ?? activeTest?['title_name'] ?? 'TestO Mock').toString(),
          'category': 'Student CBT',
          'subject': 'ALL',
          'total_questions': totalQs,
          'correct_count': calculatedScore,
          'wrong_count': answers.length - calculatedScore,
          'skipped_count': totalQs - answers.length,
          'score': calculatedScore,
          'accuracy_percentage': double.parse(acc.toStringAsFixed(1)),
          'time_spent_seconds': (totalQs * 60) - timeLeft,
        }),
      ).catchError((_) => http.Response('', 500)),
    );
    if (phone.length >= 10 && phone != 'anonymous') {
      final eduBase = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      unawaited(
        http.post(
          Uri.parse('$eduBase/api/edu/test/submit-detailed'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'phone': phone,
            'user_name': name,
            'test_title': (activeTest?['displayTitle'] ?? activeTest?['title_name'] ?? 'TestO Mock').toString(),
            'subject': (activeTest?['subject'] ?? 'General').toString(),
            'complete_step': true,
            'answers': detailedAnswers,
          }),
        ).catchError((_) => http.Response('', 500)),
      );
    }
  }

  String _formatTime(int secs) {
    int m = secs ~/ 60;
    int s = secs % 60;
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  // --- CBT EXAM UI ---
  Widget _buildExamScreen() {
    final currentQ = questions[currentIdx];
    final isSecure = _secureSessionToken.isNotEmpty;
    final enforceLock = isSecure && _isStrictSecureCbt;
    final optionKeys = <String>[];
    final optionLabels = <String>[];

    if (isSecure) {
      final rawOpts = (_cbtTamilLang && currentQ['options_ta'] is Map)
          ? (currentQ['options_ta'] as Map)
          : (currentQ['options'] is Map ? currentQ['options'] as Map : {});
      for (final k in ['A', 'B', 'C', 'D']) {
        if (rawOpts[k] != null && rawOpts[k].toString().trim().isNotEmpty) {
          optionKeys.add(k);
          optionLabels.add(rawOpts[k].toString());
        }
      }
    } else if (currentQ['options'] is List) {
      for (final e in (currentQ['options'] as List)) {
        optionKeys.add(e.toString());
        optionLabels.add(e.toString());
      }
    } else if (currentQ['options'] is Map) {
      (currentQ['options'] as Map).forEach((k, v) {
        optionKeys.add(k.toString());
        optionLabels.add('$k) $v');
      });
    }

    final questionText = isSecure
        ? ((_cbtTamilLang && (currentQ['question_ta'] ?? '').toString().isNotEmpty)
            ? currentQ['question_ta'].toString()
            : (currentQ['question_en'] ?? 'Question').toString())
        : (currentQ['question'] ?? currentQ['question_text'] ?? 'No question text').toString();

    return PopScope(
      canPop: !enforceLock,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && enforceLock) {
          _reportMobileProctorViolation('back_navigation_blocked', 'Attempted exit');
        }
      },
      child: Scaffold(
        backgroundColor: const Color(0xFF0A0F1E),
        appBar: AppBar(
          backgroundColor: const Color(0xFF1E293B),
          leading: IconButton(
            icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
            onPressed: () {
              showDialog(
                context: context,
                builder: (ctx) => AlertDialog(
                  backgroundColor: const Color(0xFF1E293B),
                  title: const Text('Exit Exam?', style: TextStyle(color: Colors.white)),
                  content: const Text('Your current progress will be lost.', style: TextStyle(color: Color(0xFF94A3B8))),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel', style: TextStyle(color: Colors.white70))),
                    TextButton(
                      onPressed: () {
                        Navigator.pop(ctx);
                        examTimer?.cancel();
                        setState(() => viewMode = 'hub');
                      },
                      child: const Text('Exit', style: TextStyle(color: Colors.redAccent)),
                    ),
                  ],
                ),
              );
            },
          ),
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(activeTest?['displayTitle'] ?? 'Mock Exam', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.bold, color: Colors.white)),
              Text(
                enforceLock
                    ? 'Q ${currentIdx + 1}/${questions.length} · 🛡️ Viol $_violationCount/$_maxViolations'
                    : (isSecure
                        ? 'Q ${currentIdx + 1}/${questions.length} · 🔓 Open Practice'
                        : 'Q ${currentIdx + 1} of ${questions.length}'),
                style: TextStyle(fontSize: 10.5, color: _violationCount > 0 ? const Color(0xFFFDA4AF) : (enforceLock ? const Color(0xFF10B981) : const Color(0xFF38BDF8))),
              ),
            ],
          ),
          actions: [
            if (isSecure)
              IconButton(
                tooltip: 'EN / தமிழ்',
                icon: Text(_cbtTamilLang ? 'EN' : 'த', style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w900, fontSize: 13)),
                onPressed: () => setState(() => _cbtTamilLang = !_cbtTamilLang),
              ),
            if (isSecure)
              IconButton(
                tooltip: 'Tools & Rough Pad',
                icon: const Icon(LucideIcons.calculator, color: Color(0xFFFBBF24), size: 19),
                onPressed: () => TestoToolsModalSheet.show(
                  context,
                  allowCalculator: _secureExamMeta?['allow_calculator'] == true,
                  initialScratch: _scratchText,
                  onScratchChanged: (v) => _scratchText = v,
                ),
              ),
            Container(
              margin: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: const Color(0xFF0A0F1E),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: timeLeft < 300 ? Colors.redAccent : const Color(0xFF8B5CF6)),
              ),
              child: Row(
                children: [
                  Icon(LucideIcons.clock, size: 13, color: timeLeft < 300 ? Colors.redAccent : const Color(0xFF8B5CF6)),
                  const SizedBox(width: 4),
                  Text(_formatTime(timeLeft), style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: timeLeft < 300 ? Colors.redAccent : Colors.white)),
                ],
              ),
            ),
            IconButton(
              icon: const Icon(LucideIcons.layoutGrid, color: Colors.white),
              onPressed: () => _openPaletteSheet(),
            ),
          ],
        ),
        body: Padding(
          padding: const EdgeInsets.all(16.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Question Prompt Card
              Card(
                color: const Color(0xFF1E293B),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Text(
                    questionText,
                    style: const TextStyle(color: Colors.white, fontSize: 15.5, height: 1.45, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
              const SizedBox(height: 14),

              // Options List
              Expanded(
                child: ListView.builder(
                  itemCount: optionKeys.length,
                  itemBuilder: (context, idx) {
                    final optKey = optionKeys[idx];
                    final optLabel = optionLabels[idx];
                    final isSelected = answers[currentIdx] == optKey;

                    return Card(
                      color: isSelected ? const Color(0xFF10B981).withValues(alpha: 0.16) : const Color(0xFF1E293B),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: isSelected ? const Color(0xFF10B981) : const Color(0xFF334155)),
                      ),
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        onTap: () {
                          setState(() {
                            if (answers[currentIdx] != null && answers[currentIdx] != optKey) {
                              _changedFlags[currentIdx] = true;
                            }
                            answers[currentIdx] = optKey;
                            final curSt = qStatus[currentIdx];
                            qStatus[currentIdx] = (curSt == 'REVIEW' || curSt == 'ANSWERED_REVIEW') ? 'ANSWERED_REVIEW' : 'ANSWERED';
                          });
                        },
                        leading: CircleAvatar(
                          radius: 14,
                          backgroundColor: isSelected ? const Color(0xFF10B981) : const Color(0xFF334155),
                          child: Text(
                            isSecure ? optKey : String.fromCharCode(65 + idx),
                            style: TextStyle(color: isSelected ? Colors.black : Colors.white70, fontSize: 12, fontWeight: FontWeight.bold),
                          ),
                        ),
                        title: Text(optLabel, style: TextStyle(color: isSelected ? Colors.white : const Color(0xFFE2E8F0), fontSize: 14)),
                        trailing: isSelected ? const Icon(LucideIcons.checkCircle2, color: Color(0xFF10B981)) : null,
                      ),
                    );
                  },
                ),
              ),

              // Bottom Exam Bar
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  OutlinedButton.icon(
                    onPressed: () {
                      setState(() {
                        qStatus[currentIdx] = answers[currentIdx]?.isNotEmpty == true ? 'ANSWERED_REVIEW' : 'REVIEW';
                        if (currentIdx < questions.length - 1) {
                          _recordCurrentQuestionTime();
                          currentIdx++;
                        }
                      });
                    },
                    icon: const Icon(LucideIcons.flag, size: 14, color: Color(0xFFA855F7)),
                    label: const Text('Review', style: TextStyle(color: Color(0xFFA855F7), fontSize: 12)),
                    style: OutlinedButton.styleFrom(side: const BorderSide(color: Color(0xFFA855F7))),
                  ),
                  TextButton(
                    onPressed: () {
                      setState(() {
                        answers.remove(currentIdx);
                        qStatus[currentIdx] = 'NOT_ANSWERED';
                      });
                    },
                    child: const Text('Clear', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
                  ),
                  if (currentIdx > 0)
                    IconButton(
                      icon: const Icon(LucideIcons.chevronLeft, color: Colors.white),
                      onPressed: () {
                        _recordCurrentQuestionTime();
                        setState(() => currentIdx--);
                      },
                    ),
                  ElevatedButton(
                    onPressed: () {
                      if (currentIdx < questions.length - 1) {
                        _recordCurrentQuestionTime();
                        setState(() => currentIdx++);
                      } else {
                        _showSubmitConfirm();
                      }
                    },
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981)),
                    child: Text(
                      currentIdx < questions.length - 1 ? 'Save & Next' : 'Finish',
                      style: const TextStyle(color: Colors.black, fontWeight: FontWeight.w900),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openPaletteSheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF0F172A),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Question Palette', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 18)),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: List.generate(questions.length, (idx) {
                final st = qStatus[idx] ?? 'NOT_VISITED';
                Color bg = const Color(0xFF334155);
                if (st == 'ANSWERED') bg = const Color(0xFF10B981);
                if (st == 'NOT_ANSWERED') bg = const Color(0xFFEF4444);
                if (st == 'REVIEW' || st == 'ANSWERED_REVIEW') bg = const Color(0xFFA855F7);

                return InkWell(
                  onTap: () {
                    Navigator.pop(ctx);
                    setState(() => currentIdx = idx);
                  },
                  child: Stack(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: bg,
                          borderRadius: BorderRadius.circular(8),
                          border: currentIdx == idx ? Border.all(color: Colors.white, width: 2) : null,
                        ),
                        alignment: Alignment.center,
                        child: Text('${idx + 1}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                      ),
                      if (st == 'ANSWERED_REVIEW')
                        const Positioned(
                          right: 3,
                          bottom: 3,
                          child: CircleAvatar(radius: 4, backgroundColor: Color(0xFF10B981)),
                        ),
                    ],
                  ),
                );
              }),
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: () {
                Navigator.pop(ctx);
                _showSubmitConfirm();
              },
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), minimumSize: const Size.fromHeight(44)),
              child: const Text('Submit Exam', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
            ),
          ],
        ),
      ),
    );
  }

  void _showSubmitConfirm() {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1E293B),
        title: const Text('Submit Test?', style: TextStyle(color: Colors.white)),
        content: Text('You have answered ${answers.length} out of ${questions.length} questions.', style: const TextStyle(color: Color(0xFF94A3B8))),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Continue Test', style: TextStyle(color: Colors.white70))),
          ElevatedButton(
            onPressed: () {
              Navigator.pop(ctx);
              _submitExam();
            },
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981)),
            child: const Text('Yes, Submit', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );
  }

  // --- RESULTS UI ---
  Widget _buildResultScreen() {
    final secSummary = (_secureResultPayload?['score_summary'] as Map?)?.cast<String, dynamic>();
    final youtubeUrl = (_secureResultPayload?['youtube_url'] ?? _secureExamMeta?['youtube_url'] ?? '').toString().trim();
    final hasSolutionVideo = extractEduYouTubeVideoId(youtubeUrl).isNotEmpty;
    final accuracy = secSummary != null
        ? '${secSummary['accuracy_pct'] ?? 0}'
        : (questions.isNotEmpty ? ((score / questions.length) * 100).toStringAsFixed(1) : '0');
    final proctorStatus = (secSummary?['proctor_status'] ?? '').toString();
    final isOpenPractice = proctorStatus == 'open_practice' || (_secureExamMeta != null && _secureExamMeta?['strict_cbt'] == false);
    final proctorClean = !isOpenPractice && proctorStatus != 'flagged' && _violationCount == 0;
    final badgeColor = isOpenPractice
        ? const Color(0xFF38BDF8)
        : (proctorClean ? const Color(0xFF10B981) : const Color(0xFFF59E0B));
    final badgeText = isOpenPractice
        ? '📘 Open Practice Attempt (Proctoring Off)'
        : (proctorClean ? '🛡️ Verified Clean CBT (0 Violations)' : '⚠️ Proctoring Flag ($_violationCount Violations)');

    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        title: const Text('Verified CBT Scorecard', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
        backgroundColor: const Color(0xFF1E293B),
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => setState(() => viewMode = 'hub'),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: const Color(0xFF1E293B),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
            child: Padding(
              padding: const EdgeInsets.all(20.0),
              child: Column(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: badgeColor.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(99),
                    ),
                    child: Text(
                      badgeText,
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: isOpenPractice ? const Color(0xFF7DD3FC) : (proctorClean ? const Color(0xFF6EE7B7) : const Color(0xFFFBBF24)),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  CircleAvatar(
                    radius: 38,
                    backgroundColor: const Color(0xFF8B5CF6).withValues(alpha: 0.2),
                    child: Text('$accuracy%', style: const TextStyle(color: Color(0xFF8B5CF6), fontSize: 19, fontWeight: FontWeight.bold)),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    secSummary != null
                        ? 'Net Marks: ${secSummary['net_marks']} / ${secSummary['max_marks']}'
                        : 'Score: $score / ${questions.length}',
                    style: const TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.bold),
                  ),
                  if (secSummary != null) ...[
                    const SizedBox(height: 4),
                    Text(
                      '${secSummary['correct_count']}✅ Correct · ${secSummary['wrong_count']}❌ Wrong (-${secSummary['negative_marks_deducted']}) · ${secSummary['skipped_count']} Skipped',
                      style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                    ),
                  ],
                  const SizedBox(height: 14),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      ElevatedButton.icon(
                        onPressed: () {
                          if (_secureExamMeta != null) {
                            _launchSecureServerCbt(
                              int.tryParse('${_secureExamMeta?['day_number'] ?? 1}') ?? 1,
                              int.tryParse('${_secureExamMeta?['hour_number'] ?? 1}') ?? 1,
                              (_secureExamMeta?['sections'] is List && (_secureExamMeta!['sections'] as List).isNotEmpty)
                                  ? _secureExamMeta!['sections'][0].toString()
                                  : '',
                            );
                          } else {
                            _startExam(activeTest);
                          }
                        },
                        icon: const Icon(LucideIcons.rotateCcw, size: 16, color: Colors.white),
                        label: const Text('Retake CBT', style: TextStyle(color: Colors.white)),
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF8B5CF6)),
                      ),
                      const SizedBox(width: 12),
                      OutlinedButton(
                        onPressed: () => setState(() => viewMode = 'hub'),
                        child: const Text('Back to Hub', style: TextStyle(color: Color(0xFF94A3B8))),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          if (hasSolutionVideo) ...[
            const SizedBox(height: 16),
            const Text('🎥 Exam Solution & Concept Discussion', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15)),
            const SizedBox(height: 8),
            EduYoutubePlayer(
              videoUrlOrId: youtubeUrl,
              title: (secSummary?['exam_title'] ?? activeTest?['displayTitle'] ?? 'Solution Video').toString(),
            ),
          ],
          const SizedBox(height: 18),
          const Text('Detailed Review', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 18)),
          const SizedBox(height: 12),
          ...List.generate(questions.length, (idx) {
            final q = questions[idx];
            final isServerReview = q['picked_option'] != null || (q['correct_option'] != null && q['question_en'] != null);
            final uAns = isServerReview ? q['picked_option'] : answers[idx];
            final cAns = q['correct_answer'] ?? q['correct_option'] ?? q['correctAnswer'] ?? q['answer'];
            final isCorrect = isServerReview
                ? q['status'] == 'correct'
                : (uAns != null && cAns != null && (uAns.toString().trim().toLowerCase() == cAns.toString().trim().toLowerCase() || uAns.toString().startsWith('$cAns)')));
            final qTitle = (q['question_en'] ?? q['question'] ?? q['question_text'] ?? '').toString();
            final expText = (q['explanation_en'] ?? q['explanation'] ?? '').toString();

            return Card(
              color: const Color(0xFF1E293B),
              margin: const EdgeInsets.only(bottom: 12),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
                side: BorderSide(color: isCorrect ? const Color(0xFF10B981).withValues(alpha: 0.5) : const Color(0xFFEF4444).withValues(alpha: 0.5)),
              ),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Q${idx + 1}. $qTitle', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14)),
                    const SizedBox(height: 8),
                    Text('Your Answer: ${uAns ?? 'Not Answered'}', style: TextStyle(color: isCorrect ? const Color(0xFF10B981) : const Color(0xFFEF4444), fontSize: 12, fontWeight: FontWeight.bold)),
                    Text('Correct Answer: $cAns', style: const TextStyle(color: Color(0xFF10B981), fontSize: 12, fontWeight: FontWeight.bold)),
                    if (expText.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text('Explanation: $expText', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                    ],
                    if ((q['book_source_ref'] ?? '').toString().isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text('📖 Source: ${q['book_source_ref']}', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w600)),
                    ],
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerRight,
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          final messenger = ScaffoldMessenger.of(context);
                          final prefs = await SharedPreferences.getInstance();
                          final phone = prefs.getString('user_phone') ?? prefs.getString('user-phone') ?? '';
                          if (phone.length < 10) return;
                          final eduBase = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
                          await http.post(
                            Uri.parse('$eduBase/api/edu/bookmarks'),
                            headers: {'Content-Type': 'application/json'},
                            body: jsonEncode({
                              'phone': phone,
                              'item_type': 'question',
                              'item_ref_id': 'testo_q_${q['id'] ?? idx}_${qTitle.hashCode}',
                              'subject': (q['subject'] ?? activeTest?['subject'] ?? 'General').toString(),
                              'title': qTitle.length > 110 ? qTitle.substring(0, 110) : qTitle,
                              'content_json': {'text': '$qTitle\nCorrect: $cAns\n${q['explanation'] ?? ''}'},
                            }),
                          ).catchError((_) => http.Response('', 500));
                          messenger.showSnackBar(const SnackBar(content: Text('Saved to AISOLOGY Revision Vault!')));
                        },
                        icon: const Icon(LucideIcons.bookmarkPlus, size: 14, color: Color(0xFF10B981)),
                        label: const Text('Bookmark Q', style: TextStyle(color: Color(0xFF10B981), fontSize: 11.5)),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }),
        ],
      ),
    );
  }

  Future<void> _startPyqOrSeriesSprint(String examFilter, String titleLabel) async {
    try {
      final eduBase = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      final res = await http
          .get(Uri.parse('$eduBase/api/edu/pyq?exam=${Uri.encodeComponent(examFilter)}&count=5'))
          .timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        final list = (data['questions'] as List?) ?? [];
        if (list.isNotEmpty) {
          _startExam({
            'title_name': titleLabel,
            'displayTitle': titleLabel,
            'subject': examFilter.isEmpty ? 'PYQ Sprint' : examFilter,
            'additional_info': {'questions': list},
          });
          return;
        }
      }
    } catch (_) {}
    await startMicroTopicExam(titleLabel, examFilter.isEmpty ? 'AISOLOGY' : examFilter);
  }

  Future<void> startMicroTopicExam(String topicTitle, String courseName) async {
    try {
      final res = await http
          .get(Uri.parse('${AppEnv.apiUrl}/api/tuto/test/generate?count=10'))
          .timeout(const Duration(seconds: 4));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        final list = (data['questions'] as List?) ?? [];
        if (list.isNotEmpty) {
          _startExam({
            'title_name': '$topicTitle (10-Q CBT)',
            'displayTitle': '$topicTitle (Live CBT)',
            'additional_info': {'questions': list},
          });
          return;
        }
      }
    } catch (_) {}

    final mockQs = [
      {
        'question': 'Which statement accurately summarizes the core focus of "$topicTitle"?',
        'options': [
          'Structured formula & concept mastery for $courseName',
          'Non-syllabic decorative trivia only',
          'Deprecated theory excluded from state boards',
          'Applies exclusively without numerical verification',
        ],
        'correct_answer': 'Structured formula & concept mastery for $courseName',
        'explanation': 'Core mastery of "$topicTitle" directly supports $courseName exam problem-solving.',
      },
      {
        'question': 'In Tamil Nadu competitive & board evaluations, how should "$topicTitle" questions be verified?',
        'options': [
          'Verify units, boundary cases & negative-marking rules (+4 / -1)',
          'Skip dimensional analysis completely',
          'Assume all MCQ options are always numerically equal',
          'Ignore textbook standard definitions',
        ],
        'correct_answer': 'Verify units, boundary cases & negative-marking rules (+4 / -1)',
        'explanation': 'Careful boundary & unit checks avoid negative marking in NEET/TNPSC exams.',
      },
      {
        'question': 'What is the recommended daily 300×8 revision cadence after completing "$topicTitle"?',
        'options': [
          'Review formula card, solve timed MCQs & log weak topics',
          'Wait 12 months before solving any practice problem',
          'Memorize option letters (A/B/C/D) instead of concepts',
          'Skip error review after completing a mock test',
        ],
        'correct_answer': 'Review formula card, solve timed MCQs & log weak topics',
        'explanation': 'Short spaced-repetition revision turns micro-topics into exam accuracy.',
      },
    ];

    _startExam({
      'title_name': '$topicTitle (Practice CBT)',
      'displayTitle': '$topicTitle (Concept Check)',
      'additional_info': {'questions': mockQs},
    });
  }

  // --- HUB UI ---
  @override
  Widget build(BuildContext context) {
    if (viewMode == 'exam') return _buildExamScreen();
    if (viewMode == 'result') return _buildResultScreen();

    final activeCourse = syllabusCourses[selectedCourseIndex];
    final units = activeCourse['units'] as List<dynamic>? ?? [];

    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        title: Row(
          children: [
            const Icon(LucideIcons.award, color: Color(0xFF10B981)),
            const SizedBox(width: 8),
            const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('AISOLOGY TestO Hub', style: TextStyle(fontWeight: FontWeight.bold, color: Colors.white, fontSize: 16.5)),
                Text('The Study of Super-Intelligence', style: TextStyle(fontSize: 10, color: Color(0xFF34D399), fontWeight: FontWeight.w600)),
              ],
            ),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFF10B981).withValues(alpha: 0.2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.3)),
              ),
              child: const Text('தேர்வு CBT', style: TextStyle(fontSize: 10, color: Color(0xFF6EE7B7), fontWeight: FontWeight.bold)),
            ),
          ],
        ),
        backgroundColor: const Color(0xFF0A0F1E),
        elevation: 0,
      ),
      body: Column(
        children: [
          // ── Daily Habit Streak Bar ──
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF1E1B4B), Color(0xFF1E293B)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF6366F1).withValues(alpha: 0.3)),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    const Text('🔥', style: TextStyle(fontSize: 16)),
                    const SizedBox(width: 6),
                    Text(
                      '$_streakDays நாட்கள் தொடர் படிப்பு (Streak)',
                      style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
                    ),
                  ],
                ),
                Text(
                  '🪙 $_coinBalance நாணயங்கள்',
                  style: const TextStyle(color: Color(0xFFFBBF24), fontSize: 11, fontWeight: FontWeight.bold),
                ),
              ],
            ),
          ),

          // ── Thirukkural Daily Card ──
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF334155)),
            ),
            child: const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      '📜 தினமொரு குறள் • TNPSC அதிகாரம் 40: கல்வி',
                      style: TextStyle(color: Color(0xFFF59E0B), fontSize: 10, fontWeight: FontWeight.bold),
                    ),
                    Text('குறள் 391', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 9)),
                  ],
                ),
                SizedBox(height: 3),
                Text(
                  '"கற்க கசடறக் கற்பவை கற்றபின் நிற்க அதற்குத் தக."',
                  style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
                ),
                Text(
                  'பொருள்: பிழையில்லாமல் கற்க வேண்டும்; கற்ற கல்வியின் வழியில் உறுதியாக நிற்க வேண்டும்.',
                  style: TextStyle(color: Color(0xFF94A3B8), fontSize: 10),
                ),
              ],
            ),
          ),

          // Scheduled Calendar Series & PYQ Quick Sprints
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Row(
              children: [
                ActionChip(
                  backgroundColor: const Color(0xFF0E1729),
                  side: const BorderSide(color: Color(0xFF10B981)),
                  label: const Text('🎯 PREFIT Daily UPSC', style: TextStyle(color: Color(0xFF34D399), fontSize: 11, fontWeight: FontWeight.w700)),
                  onPressed: () => _startPyqOrSeriesSprint('UPSC_CSE', 'PREFIT Daily UPSC'),
                ),
                const SizedBox(width: 8),
                ActionChip(
                  backgroundColor: const Color(0xFF0E1729),
                  side: const BorderSide(color: Color(0xFF38BDF8)),
                  label: const Text("🏛️ I'M TOP TNPSC U8/U9", style: TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w700)),
                  onPressed: () => _startPyqOrSeriesSprint('TNPSC_G1', "I'M TOP TNPSC Unit 8 & 9"),
                ),
                const SizedBox(width: 8),
                ActionChip(
                  backgroundColor: const Color(0xFF0E1729),
                  side: const BorderSide(color: Color(0xFFF59E0B)),
                  label: const Text('🩺 NEET NCERT PYQ', style: TextStyle(color: Color(0xFFF59E0B), fontSize: 11, fontWeight: FontWeight.w700)),
                  onPressed: () => _startPyqOrSeriesSprint('NEET_UG', 'NEET NCERT PYQ Sprint'),
                ),
                const SizedBox(width: 8),
                ActionChip(
                  backgroundColor: const Color(0xFF0E1729),
                  side: const BorderSide(color: Color(0xFFA78BFA)),
                  label: const Text('📘 Class 10/12 Board PYQ', style: TextStyle(color: Color(0xFFA78BFA), fontSize: 11, fontWeight: FontWeight.w700)),
                  onPressed: () => _startPyqOrSeriesSprint('CLASS_10_BOARD', 'Board Chapter Blueprint'),
                ),
              ],
            ),
          ),

          // 3-Mode Switcher: 365x8 Secure CBT | Full Mocks | Syllabus 10-Q
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: const Color(0xFF111827),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Row(
              children: [
                _buildHubModeBtn(0, '🛡️ 365×8 Secure CBT'),
                _buildHubModeBtn(1, '📝 Mocks'),
                _buildHubModeBtn(2, '📚 Syllabus 10-Q'),
              ],
            ),
          ),

          // Content
          Expanded(
            child: _hubSubTab == 0
                ? _buildCourseWise365CbtHub()
                : isSyllabusMode
                ? ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      // Course Selector Chips
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: List.generate(syllabusCourses.length, (idx) {
                            final c = syllabusCourses[idx];
                            final isSel = selectedCourseIndex == idx;
                            return Padding(
                              padding: const EdgeInsets.only(right: 8),
                              child: ChoiceChip(
                                label: Text(c['title'] as String),
                                selected: isSel,
                                selectedColor: const Color(0xFF10B981),
                                backgroundColor: const Color(0xFF1E293B),
                                labelStyle: TextStyle(
                                  color: isSel ? const Color(0xFF0A0F1E) : Colors.white,
                                  fontWeight: FontWeight.bold,
                                  fontSize: 12,
                                ),
                                onSelected: (val) {
                                  if (val) setState(() => selectedCourseIndex = idx);
                                },
                              ),
                            );
                          }),
                        ),
                      ),
                      const SizedBox(height: 12),

                      // Course Header Card
                      Card(
                        color: const Color(0xFF111827),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: const BorderSide(color: Color(0xFF1E293B)),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.all(14.0),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                activeCourse['title'] as String,
                                style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                activeCourse['sub'] as String,
                                style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),

                      // Units & Micro-topics
                      ...units.map((u) {
                        final topics = u['topics'] as List<dynamic>? ?? [];
                        return Card(
                          color: const Color(0xFF111827),
                          margin: const EdgeInsets.only(bottom: 12),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                            side: const BorderSide(color: Color(0xFF1E293B)),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  u['subject'] as String,
                                  style: const TextStyle(color: Color(0xFF10B981), fontSize: 11, fontWeight: FontWeight.bold),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  u['title'] as String,
                                  style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.bold),
                                ),
                                const Divider(color: Color(0xFF1E293B), height: 16),
                                ...topics.map((t) => Container(
                                  margin: const EdgeInsets.only(bottom: 8),
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFF0F172A),
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              t['title'] as String,
                                              style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold),
                                            ),
                                            if (t['law'] != null) ...[
                                              const SizedBox(height: 2),
                                              Text(
                                                t['law'] as String,
                                                style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10),
                                              ),
                                            ],
                                          ],
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      ElevatedButton(
                                        onPressed: () => startMicroTopicExam(t['title'] as String, activeCourse['title'] as String),
                                        style: ElevatedButton.styleFrom(
                                          backgroundColor: const Color(0xFF10B981),
                                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                                          minimumSize: Size.zero,
                                        ),
                                        child: const Text('10-Q CBT', style: TextStyle(color: Color(0xFF0A0F1E), fontWeight: FontWeight.w900, fontSize: 11)),
                                      ),
                                      const SizedBox(width: 6),
                                      OutlinedButton(
                                        onPressed: () {
                                          TeachoPlayerSheet.show(
                                            context,
                                            topicTitle: t['title'] as String,
                                            subject: u['subject'] as String,
                                            courseTitle: activeCourse['title'] as String,
                                            courseId: activeCourse['id'] as String,
                                            dayNumber: 1,
                                          );
                                        },
                                        style: OutlinedButton.styleFrom(
                                          side: const BorderSide(color: Color(0xFF38BDF8)),
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                                          minimumSize: Size.zero,
                                        ),
                                        child: const Text('Player ➔', style: TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.bold, fontSize: 11)),
                                      ),
                                    ],
                                  ),
                                )),
                              ],
                            ),
                          ),
                        );
                      }),
                    ],
                  )
                : isLoading
                    ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
                    : sections.isEmpty
                        ? const Center(child: Text('No tests available right now.', style: TextStyle(color: Colors.white)))
                        : ListView.builder(
                            padding: const EdgeInsets.all(16),
                            itemCount: sections.length,
                            itemBuilder: (context, index) {
                              final section = sections[index];
                              return Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Padding(
                                    padding: const EdgeInsets.symmetric(vertical: 12.0),
                                    child: Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Expanded(
                                          child: Text(
                                            section['title'],
                                            style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.bold),
                                          ),
                                        ),
                                        Text(
                                          '${section['data'].length} Tests',
                                          style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 13),
                                        ),
                                      ],
                                    ),
                                  ),
                                  ...((section['data'] as List<dynamic>).map((test) => Card(
                                    color: const Color(0xFF1E293B),
                                    margin: const EdgeInsets.only(bottom: 12),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                                    child: ListTile(
                                      onTap: () => _startExam(test),
                                      leading: const CircleAvatar(
                                        backgroundColor: Color(0xFF27272A),
                                        child: Icon(LucideIcons.fileCheck, color: Color(0xFF10B981), size: 18),
                                      ),
                                      title: Text(
                                        test['displayTitle'] ?? test['title_name'],
                                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                                      ),
                                      subtitle: Text(
                                        '${test['questionCount']} Questions • ~30m',
                                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                                      ),
                                      trailing: ElevatedButton(
                                        onPressed: () => _startExam(test),
                                        style: ElevatedButton.styleFrom(
                                          backgroundColor: const Color(0xFF10B981),
                                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                                        ),
                                        child: const Text('Start', style: TextStyle(color: Color(0xFF0A0F1E), fontWeight: FontWeight.bold, fontSize: 12)),
                                      ),
                                    ),
                                  )).toList()),
                                ],
                              );
                            },
                          ),
          ),
        ],
      ),
    );
  }

  Widget _buildHubModeBtn(int tabIdx, String label) {
    final active = _hubSubTab == tabIdx;
    return Expanded(
      child: InkWell(
        onTap: () => setState(() {
          _hubSubTab = tabIdx;
          isSyllabusMode = tabIdx == 2;
        }),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: active ? const Color(0xFF10B981) : Colors.transparent,
            borderRadius: BorderRadius.circular(8),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: active ? const Color(0xFF0A0F1E) : const Color(0xFF94A3B8),
              fontWeight: FontWeight.bold,
              fontSize: 11,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildCourseWise365CbtHub() {
    final tracks = _cbtCatalog.isNotEmpty
        ? _cbtCatalog
        : [
            {'key': 'lkg', 'label': 'LKG'},
            {'key': 'class_10', 'label': 'Class 10'},
            {'key': 'class_12', 'label': 'Class 12'},
            {'key': 'banking', 'label': 'Banking IBPS'},
            {'key': 'neet', 'label': 'NEET UG'},
            {'key': 'jee', 'label': 'JEE Main'},
            {'key': 'tnpsc_4', 'label': 'TNPSC Gr4'},
            {'key': 'upsc', 'label': 'UPSC CSE'},
          ];

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFF111827),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: tracks.map((t) {
                      final key = t['key'].toString();
                      final sel = key == _cbtTrack;
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text((t['short'] ?? t['label'] ?? key).toString(), style: TextStyle(fontSize: 11, color: sel ? Colors.black : Colors.white, fontWeight: FontWeight.w700)),
                          selected: sel,
                          selectedColor: const Color(0xFF10B981),
                          backgroundColor: const Color(0xFF1E293B),
                          onSelected: (_) {
                            setState(() => _cbtTrack = key);
                            _loadCourseCbtSchedule();
                          },
                        ),
                      );
                    }).toList(),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          onPressed: _cbtDay > 1
                              ? () {
                                  setState(() => _cbtDay--);
                                  _loadCourseCbtSchedule();
                                }
                              : null,
                          icon: const Icon(LucideIcons.chevronLeft, color: Colors.white, size: 16),
                        ),
                        Text('Day $_cbtDay / 365', style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.w900, fontSize: 12)),
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          onPressed: _cbtDay < 365
                              ? () {
                                  setState(() => _cbtDay++);
                                  _loadCourseCbtSchedule();
                                }
                              : null,
                          icon: const Icon(LucideIcons.chevronRight, color: Colors.white, size: 16),
                        ),
                      ],
                    ),
                    Text(
                      (_cbtPattern['patternName'] ?? 'Secure CBT').toString(),
                      style: const TextStyle(color: Color(0xFFFBBF24), fontSize: 10, fontWeight: FontWeight.w800),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        Expanded(
          child: _loadingSchedule
              ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
              : ListView.builder(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
                  itemCount: _cbtScheduleSlots.length,
                  itemBuilder: (ctx, i) {
                    final s = _cbtScheduleSlots[i];
                    final yt = (s['youtube_url'] ?? '').toString().trim();
                    final hasYt = extractEduYouTubeVideoId(yt).isNotEmpty;
                    final isStrictSlot = s['strict_cbt'] != false;
                    final hr = int.tryParse('${s['hour_number'] ?? i + 1}') ?? (i + 1);
                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFF111827),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: s['is_admin_published'] == true
                              ? const Color(0xFF10B981).withValues(alpha: 0.45)
                              : const Color(0xFF1E293B),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                '⏰ Hour $hr/8 · ${s['slot_time'] ?? ''}',
                                style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w800),
                              ),
                              Text(
                                '${isStrictSlot ? '🔒 Strict' : '🔓 Open'} · ${s['has_custom_questions'] == true ? '☁️ ${s['question_count']} Qs' : '${s['question_count'] ?? 10} Qs'}',
                                style: TextStyle(color: isStrictSlot ? const Color(0xFFFBBF24) : const Color(0xFF38BDF8), fontSize: 10, fontWeight: FontWeight.w800),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text((s['exam_title'] ?? '').toString(), style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800)),
                          const SizedBox(height: 2),
                          Text(
                            '${s['subject'] ?? ''} · ${s['duration_minutes'] ?? 20}m · +${s['positive_mark'] ?? 1}/-${s['negative_mark'] ?? 0} · ${isStrictSlot ? 'Proctored CBT' : 'Open Practice'}',
                            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: isStrictSlot ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                    foregroundColor: Colors.black,
                                    padding: const EdgeInsets.symmetric(vertical: 8),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                  onPressed: () => _launchSecureServerCbt(_cbtDay, hr, (s['subject'] ?? '').toString()),
                                  icon: Icon(isStrictSlot ? LucideIcons.shieldCheck : LucideIcons.play, size: 14),
                                  label: Text(isStrictSlot ? 'Start Secure CBT' : 'Start Practice CBT', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900)),
                                ),
                              ),
                              if (hasYt) ...[
                                const SizedBox(width: 8),
                                OutlinedButton.icon(
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: const Color(0xFFFDA4AF),
                                    side: const BorderSide(color: Color(0xFFF43F5E)),
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                  onPressed: () => EduYoutubePlayerSheet.show(
                                    context,
                                    videoUrlOrId: yt,
                                    title: (s['exam_title'] ?? 'Solution Video').toString(),
                                    subject: (s['subject'] ?? '').toString(),
                                    hourNumber: hr,
                                    dayNumber: _cbtDay,
                                  ),
                                  icon: const Icon(LucideIcons.play, size: 13),
                                  label: const Text('Video', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
