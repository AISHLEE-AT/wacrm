import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:geolocator/geolocator.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/aisology_3d_brand.dart';
import '../../../core/env.dart';
import '../../../core/mode_switch_helper.dart';
import '../../../core/role_config.dart';
import '../../../core/telegram_launcher.dart';
import '../../auth/providers/auth_provider.dart';

class ProfileSetupScreen extends ConsumerStatefulWidget {
  const ProfileSetupScreen({super.key});

  @override
  ConsumerState<ProfileSetupScreen> createState() => _ProfileSetupScreenState();
}

class _ProfileSetupScreenState extends ConsumerState<ProfileSetupScreen> {
  static final List<Map<String, dynamic>> _fallbackRoles = [
    {
      'id': 'student',
      'hub_key': 'student',
      'title_en': 'Student / Learner',
      'title_ta': 'மாணவர் & தேர்வு பயிற்சி',
      'subtitle_en': 'LKG–12 boards, NEET/JEE, TNPSC/UPSC, College & Daily 300×8 lessons',
      'chip_groups': [
        {
          'key': 'exam_goal',
          'label_en': 'Primary Learning Goal',
          'options': [
            {'id': 'lkg_8_foundation', 'label_en': 'Primary & Middle School (LKG–8)'},
            {'id': 'board_9_12', 'label_en': 'High School (Class 9–12)'},
            {'id': 'neet_jee', 'label_en': 'NEET / JEE / Entrance'},
            {'id': 'college_admissions', 'label_en': 'College & TNPSC / UPSC'},
          ],
        },
        {
          'key': 'medium',
          'label_en': 'Study Medium',
          'options': [
            {'id': 'tamil', 'label_en': 'தமிழ் வழி (Tamil)'},
            {'id': 'english', 'label_en': 'English Medium'},
          ],
        },
      ],
      'dropdown': {
        'key': 'academic_class',
        'label_en': 'Current Stage / Class',
        'options': [
          {'id': 'class_lkg_5', 'label': 'Early & Primary (LKG – 5th)'},
          {'id': 'class_6_9', 'label': 'Middle School (6th – 9th)'},
          {'id': 'class_10', 'label': '10th Standard (SSLC / CBSE)'},
          {'id': 'class_11_12', 'label': '11th / 12th Higher Secondary'},
          {'id': 'college_grad', 'label': 'College / Graduate / Competitive'},
        ],
      },
    },
    {
      'id': 'parent',
      'hub_key': 'parent',
      'title_en': 'Parent / Guardian Tracker',
      'title_ta': 'பெற்றோர் வழிகாட்டி & சேர்க்கை',
      'subtitle_en': 'Track child study progress, school & college admissions',
      'chip_groups': [
        {
          'key': 'parent_focus',
          'label_en': 'Priority Area',
          'options': [
            {'id': 'daily_study_monitor', 'label_en': 'Daily Study & Test Reports'},
            {'id': 'school_admission', 'label_en': 'School Admissions (LKG–12)'},
            {'id': 'college_counseling', 'label_en': 'College Counseling (TNEA / NEET)'},
            {'id': 'scholarship_alerts', 'label_en': 'Scholarships & Exam Alerts'},
          ],
        },
      ],
      'dropdown': null,
    },
    {
      'id': 'educator',
      'hub_key': 'educator',
      'title_en': 'Teacher / Coaching Mentor',
      'title_ta': 'ஆசிரியர் & பயிற்சி மையம்',
      'subtitle_en': 'Teach students, assign daily 300×8 practice & review submissions',
      'chip_groups': [
        {
          'key': 'teaching_level',
          'label_en': 'Teaching Specialization',
          'options': [
            {'id': 'school_coaching', 'label_en': 'School Tuition (LKG–12)'},
            {'id': 'neet_jee_faculty', 'label_en': 'NEET / JEE Coaching'},
            {'id': 'govt_exam_faculty', 'label_en': 'TNPSC / UPSC / Banking'},
            {'id': 'college_skill_mentor', 'label_en': 'College & Tech Mentoring'},
          ],
        },
      ],
      'dropdown': null,
      'extra_input': {
        'key': 'teaching_subject',
        'label_en': 'Subject / Academy Name',
        'placeholder': 'e.g. Maths & Physics / Sri Sarada Academy',
      },
    },
    {
      'id': 'counselor',
      'hub_key': 'counselor',
      'title_en': 'Admissions & Career Counselor',
      'title_ta': 'கல்லூரி சேர்க்கை ஆலோசகர்',
      'subtitle_en': 'Guide students on TNEA, NEET, JoSAA cutoffs, scholarships & degrees',
      'chip_groups': [
        {
          'key': 'counseling_track',
          'label_en': 'Consultancy Stream',
          'options': [
            {'id': 'tnea_eng', 'label_en': 'Engineering (TNEA / JoSAA)'},
            {'id': 'neet_med', 'label_en': 'Medical / Paramedical (NEET)'},
            {'id': 'arts_science_law', 'label_en': 'Arts, Science & Law'},
            {'id': 'abroad_scholarships', 'label_en': 'Scholarships & Study Abroad'},
          ],
        },
      ],
      'dropdown': null,
    },
  ];

  // 0 = Name & WhatsApp Username, 1 = PIN & 1-Click Location/Address,
  // 2 = Camera/Upload Photo, 3 = Module Pick, 4 = Module Preferences, 5 = Daily Gemini AI Key, 6 = What Next
  int _step = 0;
  List<Map<String, dynamic>> _roles = List<Map<String, dynamic>>.from(_fallbackRoles);
  String _selectedRoleId = 'student';
  final Map<String, String> _selections = {};

  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _pincodeCtrl = TextEditingController();
  final TextEditingController _addressCtrl = TextEditingController();
  final TextEditingController _extraCtrl = TextEditingController();
  final TextEditingController _upiCtrl = TextEditingController();
  final TextEditingController _geminiCtrl = TextEditingController();
  final TextEditingController _courseSearchCtrl = TextEditingController();

  String _waPhone = '';
  String _courseCatFilter = 'all';
  bool _verifyingGem = false;
  bool? _gemValid;
  String _gemVerifyMsg = '';
  double? _lat;
  double? _lng;
  String? _resolvedGeoText;
  String? _localPhotoPath;
  String? _avatarUrl;
  bool _locating = false;
  bool _uploadingPhoto = false;
  bool _saving = false;
  bool _isRegisteredUser = false;
  List<Map<String, dynamic>> _nextSteps = [];

  String get _apiBase => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  Map<String, dynamic> get _currentRole =>
      _roles.firstWhere((r) => r['id'] == _selectedRoleId, orElse: () => _roles.first);

  @override
  void initState() {
    super.initState();
    _initData();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _pincodeCtrl.dispose();
    _addressCtrl.dispose();
    _extraCtrl.dispose();
    _upiCtrl.dispose();
    _geminiCtrl.dispose();
    _courseSearchCtrl.dispose();
    super.dispose();
  }

  Future<void> _initData() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      _waPhone = prefs.getString('user_phone') ?? '';
      final n = prefs.getString('user_name') ?? '';
      final p = prefs.getString('user_pincode') ?? '';
      final addr = prefs.getString('user_full_address') ?? '';
      final u = prefs.getString('user_upi') ?? '';
      final g = prefs.getString('gemini_api_key') ?? '';
      final av = prefs.getString('user_avatar_url') ?? '';
      final savedRole = prefs.getString('supro_role_id');
      if (n.isNotEmpty && !RegExp(r'^(User\s+\d+|Aisology User|SuprO User)$', caseSensitive: false).hasMatch(n)) {
        _nameCtrl.text = n;
      }
      if (p.length == 6) {
        _pincodeCtrl.text = p;
        _lookupPincode(p);
      }
      if (addr.isNotEmpty) _addressCtrl.text = addr;
      if (u.isNotEmpty) _upiCtrl.text = u;
      if (g.isNotEmpty) _geminiCtrl.text = g;
      if (av.isNotEmpty) _avatarUrl = av;
      if (savedRole != null && _roles.any((r) => r['id'] == savedRole)) {
        _selectedRoleId = savedRole;
      }
      final onbDone = prefs.getBool('onboarding_complete') ?? false;
      if (onbDone && p.length == 6 && _nameCtrl.text.trim().isNotEmpty) {
        _isRegisteredUser = true;
        _step = 3;
      }
      _seedDefaultsForRole(_selectedRoleId);
    });

    final remoteSchema = await ref.read(authControllerProvider.notifier).fetchOnboardingSchema();
    final remoteRoles = remoteSchema?['roles'];
    if (mounted && remoteRoles is List && remoteRoles.isNotEmpty) {
      setState(() {
        _roles = remoteRoles.map((e) => Map<String, dynamic>.from(e as Map)).toList();
        if (!_isRegisteredUser) _selectedRoleId = 'student';
        if (!_roles.any((r) => r['id'] == _selectedRoleId)) {
          _selectedRoleId = _roles.first['id'].toString();
        }
        _seedDefaultsForRole(_selectedRoleId);
      });
    }
    try {
      final res = await http.get(Uri.parse('$_apiBase/api/testo/courses')).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200 && mounted) {
        final data = json.decode(res.body) as Map<String, dynamic>;
        final catalog = (data['courses'] as List?) ?? [];
        if (catalog.isNotEmpty) {
          setState(() {
            for (final r in _roles) {
              if (r['id'] == 'student' && r['dropdown'] is Map) {
                final dd = Map<String, dynamic>.from(r['dropdown'] as Map);
                dd['options'] = catalog.map((c) {
                  final cm = c as Map;
                  return {'id': cm['key']?.toString() ?? '', 'label': cm['label']?.toString() ?? cm['key']?.toString() ?? ''};
                }).where((o) => o['id']!.isNotEmpty).toList();
                r['dropdown'] = dd;
              }
            }
            _seedDefaultsForRole(_selectedRoleId);
          });
        }
      }
    } catch (_) {}
  }

  void _seedDefaultsForRole(String roleId) {
    final role = _roles.firstWhere((r) => r['id'] == roleId, orElse: () => _roles.first);
    final groups = (role['chip_groups'] as List?) ?? [];
    for (final grp in groups) {
      final key = grp['key']?.toString() ?? '';
      final opts = (grp['options'] as List?) ?? [];
      if (key.isNotEmpty && opts.isNotEmpty && !_selections.containsKey(key)) {
        _selections[key] = opts.first['id'].toString();
      }
    }
    final dd = role['dropdown'] as Map<String, dynamic>?;
    if (dd != null) {
      final ddKey = dd['key']?.toString() ?? '';
      final ddOpts = (dd['options'] as List?) ?? [];
      if (ddKey.isNotEmpty && ddOpts.isNotEmpty && !_selections.containsKey(ddKey)) {
        _selections[ddKey] = ddOpts.first['id'].toString();
      }
    }
  }

  Future<void> _lookupPincode(String pin) async {
    final clean = pin.replaceAll(RegExp(r'\D'), '');
    if (clean.length != 6) return;
    try {
      final res = await http.get(Uri.parse('$_apiBase/api/geo/pincode/$clean')).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = json.decode(res.body) as Map<String, dynamic>;
        final geo = data['geo'] as Map<String, dynamic>?;
        if (geo != null && mounted) {
          final area = (geo['area'] ?? geo['village'] ?? '').toString();
          final taluk = (geo['taluk'] ?? '').toString();
          final district = (geo['district'] ?? '').toString();
          final fullAddr = (geo['full_address'] ?? geo['location_label'] ?? '').toString();
          setState(() {
            _resolvedGeoText = 'Area: $area · Taluk: $taluk · District: $district ($clean)';
            if (fullAddr.isNotEmpty) _addressCtrl.text = fullAddr;
          });
        }
      }
    } catch (_) {}
  }

  Future<void> _pinCurrentLocation() async {
    setState(() => _locating = true);
    try {
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (!enabled) {
        _showSnack('Enable GPS or enter your 6-digit PIN code manually.', isErr: true);
        return;
      }
      LocationPermission perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        _showSnack('Location permission denied — enter 6-digit PIN code.', isErr: true);
        return;
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium),
      ).timeout(const Duration(seconds: 8));

      _lat = pos.latitude;
      _lng = pos.longitude;
      final res = await http.get(
        Uri.parse('$_apiBase/api/geo/reverse?lat=${pos.latitude}&lng=${pos.longitude}'),
      ).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = json.decode(res.body) as Map<String, dynamic>;
        final geo = data['geo'] as Map<String, dynamic>?;
        if (geo != null && mounted) {
          final pin = (geo['pincode'] ?? '').toString();
          final area = (geo['area'] ?? geo['village'] ?? '').toString();
          final taluk = (geo['taluk'] ?? '').toString();
          final district = (geo['district'] ?? '').toString();
          final fullAddr = (geo['full_address'] ?? geo['location_label'] ?? '').toString();
          setState(() {
            if (pin.length == 6) _pincodeCtrl.text = pin;
            _resolvedGeoText = 'Area: $area · Taluk: $taluk · District: $district ($pin)';
            if (fullAddr.isNotEmpty) _addressCtrl.text = fullAddr;
          });
          _showSnack('Fetched Area, District & Complete Address!');
        }
      }
    } catch (_) {
      _showSnack('GPS timed out — enter 6-digit PIN code directly.', isErr: true);
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _pickAndUploadPhoto(ImageSource source) async {
    try {
      final picker = ImagePicker();
      final picked = await picker.pickImage(
        source: source,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );
      if (picked == null) return;
      setState(() {
        _localPhotoPath = picked.path;
        _uploadingPhoto = true;
      });
      final url = await ref.read(authControllerProvider.notifier).uploadProfilePhoto(
        phone: _waPhone,
        filePath: picked.path,
      );
      if (mounted) {
        setState(() {
          _avatarUrl = url;
          _uploadingPhoto = false;
        });
        _showSnack('Photo uploaded & saved to your AISOLOGY profile!');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _uploadingPhoto = false);
        _showSnack('Photo upload failed: $e', isErr: true);
      }
    }
  }

  Future<void> _saveOnboarding({bool requireGemini = false}) async {
    final gem = _geminiCtrl.text.trim();
    if (requireGemini && gem.isEmpty) {
      _showSnack(
        'Tap "Get Free Gemini API Key Online" to copy your AIza... key, or tap "Skip for now".',
        isErr: true,
      );
      return;
    }
    setState(() => _saving = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      final phone = _waPhone.isNotEmpty ? _waPhone : (prefs.getString('user_phone') ?? '');
      if (phone.length < 10) {
        if (mounted) context.go('/login');
        return;
      }

      final role = _currentRole;
      final extra = role['extra_input'] as Map<String, dynamic>?;
      final mergedSelections = Map<String, dynamic>.from(_selections);
      if (extra != null && _extraCtrl.text.trim().isNotEmpty) {
        mergedSelections[extra['key'].toString()] = _extraCtrl.text.trim();
      }

      final upi = _upiCtrl.text.trim();
      final fullAddress = _addressCtrl.text.trim();
      if (upi.isNotEmpty) await prefs.setString('user_upi', upi);
      if (gem.isNotEmpty) {
        await prefs.setString('gemini_api_key', gem);
        await const FlutterSecureStorage().write(key: 'gemini_api_key', value: gem);
      }
      if (fullAddress.isNotEmpty) await prefs.setString('user_full_address', fullAddress);

      final res = await ref.read(authControllerProvider.notifier).completeOnboarding(
        phone: phone,
        fullName: _nameCtrl.text.trim(),
        pincode: _pincodeCtrl.text.replaceAll(RegExp(r'\D'), ''),
        latitude: _lat,
        longitude: _lng,
        fullAddress: fullAddress.isNotEmpty ? fullAddress : null,
        avatarUrl: _avatarUrl,
        geminiApiKey: gem.isNotEmpty ? gem : null,
        roleId: _selectedRoleId,
        selections: mergedSelections,
      );

      if (upi.isNotEmpty || gem.isNotEmpty) {
        await http.post(
          Uri.parse('$_apiBase/api/profile/update'),
          headers: {'Content-Type': 'application/json'},
          body: json.encode({
            'phone': phone,
            if (upi.isNotEmpty) 'upi_id': upi,
            if (gem.isNotEmpty) 'gemini_api_key': gem,
            if (fullAddress.isNotEmpty) 'full_address': fullAddress,
          }),
        ).timeout(const Duration(seconds: 5)).catchError((_) => http.Response('', 500));
      }

      await prefs.setString('supro_role_id', _selectedRoleId);
      await prefs.setString('tuto_student_onboarding_completed', 'true');
      final selCourse = (res['selected_course_id'] ?? res['selected_track'] ?? mergedSelections['academic_class'] ?? '').toString();
      if (selCourse.isNotEmpty) {
        await prefs.setString('student-academic-class', selCourse);
        await prefs.setString('tuto_active_course_id', selCourse);
        await prefs.setString('supro_edu_track', (res['selected_track'] ?? selCourse).toString());
      }
      if ((res['selected_board'] ?? '').toString().isNotEmpty) {
        await prefs.setString('supro_edu_board', res['selected_board'].toString());
      }
      await prefs.setString('supro_active_learner_key', 'primary');
      await prefs.setInt('supro_unlocked_day', int.tryParse('${res['unlocked_day'] ?? 1}') ?? 1);
      await prefs.setString(
        'selected_module',
        RoleConfig.getExperience(RoleConfig.fromString(_selectedRoleId)).heroRoute,
      );
      final hasPin = res['has_pin'] == true || res['hasPin'] == true || (prefs.getBool('supro_has_pin') ?? false);
      if (!hasPin) {
        if (!mounted) return;
        context.go('/onboarding/set-pin');
        return;
      }

      final rawNext = res['next_steps'];
      final parsedNext = rawNext is List
          ? rawNext.map((e) => Map<String, dynamic>.from(e as Map)).toList()
          : <Map<String, dynamic>>[];

      if (!mounted) return;
      setState(() {
        _nextSteps = parsedNext;
        _step = 6;
      });
    } catch (e) {
      _showSnack(e.toString(), isErr: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _showSnack(String msg, {bool isErr = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: isErr ? Colors.redAccent : const Color(0xFF10B981),
        content: Text(msg),
      ),
    );
  }

  IconData _roleIcon(String roleId) {
    switch (roleId) {
      case 'student':
        return LucideIcons.graduationCap;
      case 'parent':
        return LucideIcons.users;
      case 'educator':
        return LucideIcons.bookOpen;
      case 'counselor':
        return LucideIcons.compass;
      default:
        return LucideIcons.graduationCap;
    }
  }

  Color _roleAccent(String roleId) {
    switch (roleId) {
      case 'student':
        return const Color(0xFF38BDF8);
      case 'parent':
        return const Color(0xFF10B981);
      case 'educator':
        return const Color(0xFFF59E0B);
      case 'counselor':
        return const Color(0xFFA78BFA);
      default:
        return const Color(0xFF34D399);
    }
  }

  Future<void> _launchNextStep(Map<String, dynamic> step) async {
    final webUrl = (step['web_url'] ?? '').toString();
    final route = (step['flutter_route'] ?? '/home').toString();
    if (webUrl.startsWith('https://t.me/') ||
        webUrl.startsWith('https://telegram.me/') ||
        webUrl.startsWith('tg://')) {
      await TelegramLauncher.openBot(context, rawUrl: webUrl);
      return;
    }
    if (!mounted) return;
    context.go(route.startsWith('/') ? route : '/home');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      bottomNavigationBar: const AisologyBrandFooter(),
      body: SafeArea(
        child: Column(
          children: [
            _buildTopProgress(),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 220),
                  child: switch (_step) {
                    0 => _buildIdentityStep(),
                    1 => _buildLocationStep(),
                    2 => _buildPhotoStep(),
                    3 => _buildModulePickerStep(),
                    4 => _buildModuleOptionsStep(),
                    5 => _buildGeminiKeyStep(),
                    _ => _buildNextStepsStep(),
                  },
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTopProgress() {
    final stepSpecs = _isRegisteredUser
        ? const [
            {'label': '1 · Name', 'step': 0},
            {'label': '2 · Loc', 'step': 1},
            {'label': '3 · Photo', 'step': 2},
            {'label': '4 · Mode', 'step': 3},
            {'label': '5 · Setup', 'step': 4},
            {'label': '6 · AI Key', 'step': 5},
          ]
        : const [
            {'label': '1 · Name', 'step': 0},
            {'label': '2 · Loc', 'step': 1},
            {'label': '3 · Photo', 'step': 2},
            {'label': '4 · Course', 'step': 4},
            {'label': '5 · AI Key', 'step': 5},
          ];
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                _isRegisteredUser ? 'AISOLOGY · SWITCH APP MODE (@$_waPhone)' : (_waPhone.isNotEmpty ? 'AISOLOGY · USERNAME @$_waPhone' : 'AISOLOGY · NEW USER SETUP'),
                style: const TextStyle(color: Color(0xFF10B981), fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1.0),
              ),
              const Spacer(),
              if (_isRegisteredUser)
                TextButton(
                  onPressed: () => context.go('/profile'),
                  child: const Text('Edit Profile ↗', style: TextStyle(color: Color(0xFF38BDF8), fontSize: 12)),
                )
              else if (_step == 6)
                TextButton(
                  onPressed: () => context.go('/home'),
                  child: const Text('Enter Home →', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
                ),
            ],
          ),
          if (!_isRegisteredUser) ...[
          const SizedBox(height: 8),
          Row(
            children: List.generate(stepSpecs.length, (i) {
              final targetStep = stepSpecs[i]['step'] as int;
              final active = targetStep == _step;
              final done = _step > targetStep;
              return Expanded(
                child: Container(
                  margin: EdgeInsets.only(right: i < stepSpecs.length - 1 ? 5 : 0),
                  padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 4),
                  decoration: BoxDecoration(
                    color: active
                        ? const Color(0xFF10B981).withValues(alpha: 0.16)
                        : (done ? const Color(0xFF064E3B).withValues(alpha: 0.35) : const Color(0xFF0F172A)),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: active ? const Color(0xFF10B981) : const Color(0xFF1E293B),
                    ),
                  ),
                  child: Text(
                    stepSpecs[i]['label'].toString(),
                    textAlign: TextAlign.center,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: active || done ? Colors.white : const Color(0xFF64748B),
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              );
            }),
          ),
          ],
        ],
      ),
    );
  }

  // STEP 0: Permanent WhatsApp Username Key + Official Name
  Widget _buildIdentityStep() {
    return Column(
      key: const ValueKey('step_identity'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Your Official Identity',
          style: TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w900),
        ),
        const SizedBox(height: 6),
        const Text(
          'Your verified WhatsApp number is permanently saved as your unique AISOLOGY Username Key.',
          style: TextStyle(color: Color(0xFF94A3B8), fontSize: 13, height: 1.4),
        ),
        const SizedBox(height: 18),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFF10B981).withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.35)),
          ),
          child: Row(
            children: [
              const Icon(LucideIcons.shieldCheck, color: Color(0xFF34D399), size: 22),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'PERMANENT WHATSAPP USERNAME KEY',
                      style: TextStyle(color: Color(0xFF34D399), fontSize: 10, fontWeight: FontWeight.w900, letterSpacing: 1),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      _waPhone.isNotEmpty ? '+91 $_waPhone  (Username: $_waPhone)' : 'Verified via WhatsApp',
                      style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w800),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        TextField(
          controller: _nameCtrl,
          style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700),
          decoration: InputDecoration(
            labelText: 'Official Full Name *',
            labelStyle: const TextStyle(color: Color(0xFF94A3B8)),
            prefixIcon: const Icon(LucideIcons.user, color: Color(0xFF10B981), size: 18),
            filled: true,
            fillColor: const Color(0xFF0F172A),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
          ),
        ),
        const SizedBox(height: 24),
        SizedBox(
          height: 52,
          child: ElevatedButton(
            onPressed: () {
              if (_nameCtrl.text.trim().length < 2) {
                _showSnack('Please enter your official full name.', isErr: true);
                return;
              }
              setState(() => _step = 1);
            },
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF10B981),
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            ),
            child: const Text('Next: PIN Code & Live Location →', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14.5)),
          ),
        ),
      ],
    );
  }

  // STEP 1: Single-Click GPS Location + PIN Code + Area + District + Complete Address
  Widget _buildLocationStep() {
    return Column(
      key: const ValueKey('step_location'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Location & Complete Address',
          style: TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w900),
        ),
        const SizedBox(height: 6),
        const Text(
          'Tap 1-Click Location Fetch or type your 6-digit PIN code to load Area, District & Complete Address into your profile.',
          style: TextStyle(color: Color(0xFF94A3B8), fontSize: 13, height: 1.4),
        ),
        const SizedBox(height: 16),
        SizedBox(
          height: 50,
          child: ElevatedButton.icon(
            onPressed: _locating ? null : _pinCurrentLocation,
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF0284C7),
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            ),
            icon: _locating
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Icon(LucideIcons.navigation, size: 18),
            label: Text(
              _locating ? 'Fetching GPS & Postal Address...' : '📍 Single-Click Fetch Location & Address',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
            ),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _pincodeCtrl,
          keyboardType: TextInputType.number,
          maxLength: 6,
          style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
          onChanged: (v) {
            if (v.replaceAll(RegExp(r'\D'), '').length == 6) _lookupPincode(v);
          },
          decoration: InputDecoration(
            counterText: '',
            labelText: '6-Digit PIN Code *',
            labelStyle: const TextStyle(color: Color(0xFF94A3B8)),
            prefixIcon: const Icon(LucideIcons.mapPin, color: Color(0xFF10B981), size: 18),
            filled: true,
            fillColor: const Color(0xFF0F172A),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
          ),
        ),
        if (_resolvedGeoText != null) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFF064E3B).withValues(alpha: 0.45),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.4)),
            ),
            child: Text(_resolvedGeoText!, style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 12, fontWeight: FontWeight.w700)),
          ),
        ],
        const SizedBox(height: 12),
        TextField(
          controller: _addressCtrl,
          maxLines: 3,
          style: const TextStyle(color: Colors.white, fontSize: 13.5),
          decoration: InputDecoration(
            labelText: 'Complete Address (Area, Taluk, District, PIN)',
            labelStyle: const TextStyle(color: Color(0xFF94A3B8)),
            alignLabelWithHint: true,
            filled: true,
            fillColor: const Color(0xFF0F172A),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
          ),
        ),
        const SizedBox(height: 20),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() => _step = 0),
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFF94A3B8),
                side: const BorderSide(color: Color(0xFF334155)),
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 15),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              child: const Text('← Back'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: SizedBox(
                height: 52,
                child: ElevatedButton(
                  onPressed: () {
                    final pin = _pincodeCtrl.text.replaceAll(RegExp(r'\D'), '');
                    if (pin.length != 6) {
                      _showSnack('Please enter or fetch a valid 6-digit PIN code.', isErr: true);
                      return;
                    }
                    setState(() => _step = 2);
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  child: const Text('Next: Profile Photo →', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }

  // STEP 2: Camera Capture or Upload Photo
  Widget _buildPhotoStep() {
    ImageProvider? avatarImg;
    if (_localPhotoPath != null) {
      avatarImg = FileImage(File(_localPhotoPath!));
    } else if (_avatarUrl != null && _avatarUrl!.isNotEmpty) {
      avatarImg = NetworkImage(_avatarUrl!);
    }

    return Column(
      key: const ValueKey('step_photo'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Profile Photo',
          style: TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w900),
        ),
        const SizedBox(height: 6),
        const Text(
          'Take a photo directly with your camera or upload from your phone gallery for your AISOLOGY Digital ID.',
          style: TextStyle(color: Color(0xFF94A3B8), fontSize: 13, height: 1.4),
        ),
        const SizedBox(height: 24),
        Center(
          child: Stack(
            alignment: Alignment.center,
            children: [
              Container(
                width: 120,
                height: 120,
                decoration: BoxDecoration(
                  color: const Color(0xFF0F172A),
                  shape: BoxShape.circle,
                  border: Border.all(color: const Color(0xFF10B981), width: 2.5),
                  image: avatarImg != null ? DecorationImage(image: avatarImg, fit: BoxFit.cover) : null,
                ),
                child: avatarImg == null
                    ? const Icon(LucideIcons.user, size: 46, color: Color(0xFF34D399))
                    : null,
              ),
              if (_uploadingPhoto)
                const CircularProgressIndicator(color: Color(0xFF10B981)),
            ],
          ),
        ),
        const SizedBox(height: 22),
        Row(
          children: [
            Expanded(
              child: ElevatedButton.icon(
                onPressed: _uploadingPhoto ? null : () => _pickAndUploadPhoto(ImageSource.camera),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF0284C7),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                icon: const Icon(LucideIcons.camera, size: 18),
                label: const Text('Camera Photo', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: OutlinedButton.icon(
                onPressed: _uploadingPhoto ? null : () => _pickAndUploadPhoto(ImageSource.gallery),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.white,
                  side: const BorderSide(color: Color(0xFF334155)),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                icon: const Icon(LucideIcons.image, size: 18),
                label: const Text('Upload Photo', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
          ],
        ),
        const SizedBox(height: 24),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() => _step = 1),
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFF94A3B8),
                side: const BorderSide(color: Color(0xFF334155)),
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 15),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              child: const Text('← Back'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: SizedBox(
                height: 52,
                child: ElevatedButton(
                  onPressed: _uploadingPhoto
                      ? null
                      : () => setState(() {
                            if (!_isRegisteredUser) {
                              _selectedRoleId = 'student';
                              _seedDefaultsForRole('student');
                              _step = 4;
                            } else {
                              _step = 3;
                            }
                          }),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  child: Text(
                    _isRegisteredUser
                        ? (_avatarUrl != null ? 'Next: Choose Module →' : 'Skip / Choose Module →')
                        : (_avatarUrl != null ? 'Next: Select Course →' : 'Skip & Select Course →'),
                    style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14),
                  ),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }

  // STEP 3: Choose App Module
  Widget _buildModulePickerStep() {
    return Column(
      key: const ValueKey('role_step'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Select Your Module',
          style: TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w900),
        ),
        const SizedBox(height: 6),
        const Text(
          'Choose how you want to use AISOLOGY — we tailor every screen for your primary work.',
          style: TextStyle(color: Color(0xFF94A3B8), fontSize: 13, height: 1.4),
        ),
        const SizedBox(height: 16),
        ..._roles.map((r) {
          final id = r['id'].toString();
          final selected = id == _selectedRoleId;
          final accent = _roleAccent(id);
          return Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: InkWell(
              onTap: () async {
                if (_isRegisteredUser && _waPhone.length >= 10) {
                  final res = await ModeSwitchHelper.switchMode(
                    context,
                    ref,
                    phone: _waPhone,
                    targetRoleId: id,
                  );
                  if (res != null && res['switched'] == true && mounted) {
                    context.go('/home');
                  }
                  return;
                }
                setState(() {
                  _selectedRoleId = id;
                  _seedDefaultsForRole(id);
                  _step = 4;
                });
              },
              borderRadius: BorderRadius.circular(18),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: selected ? accent.withValues(alpha: 0.14) : const Color(0xFF0F172A),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: selected ? accent : const Color(0xFF1E293B), width: selected ? 1.5 : 1),
                ),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: accent.withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Icon(_roleIcon(id), color: accent, size: 24),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            r['title_en'].toString(),
                            style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            r['title_ta'].toString(),
                            style: TextStyle(color: accent, fontSize: 12, fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            r['subtitle_en'].toString(),
                            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                    const Icon(LucideIcons.chevronRight, color: Color(0xFF64748B), size: 20),
                  ],
                ),
              ),
            ),
          );
        }),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: () => _isRegisteredUser ? context.go('/home') : setState(() => _step = 2),
            child: Text(_isRegisteredUser ? '← Back to Home' : '← Back to Photo', style: const TextStyle(color: Color(0xFF94A3B8))),
          ),
        ),
      ],
    );
  }

  // STEP 4: Module Specific Preferences + Finish -> Final Set App PIN
  Widget _buildModuleOptionsStep() {
    final role = _currentRole;
    final accent = _roleAccent(_selectedRoleId);
    final groups = (role['chip_groups'] as List?) ?? [];
    final dropdown = role['dropdown'] as Map<String, dynamic>?;
    final extraInput = role['extra_input'] as Map<String, dynamic>?;

    return Column(
      key: ValueKey('questions_$_selectedRoleId'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: accent.withValues(alpha: 0.12),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: accent.withValues(alpha: 0.4)),
          ),
          child: Row(
            children: [
              Icon(_roleIcon(_selectedRoleId), color: accent, size: 22),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(role['title_en'].toString(), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 14)),
                    Text(role['title_ta'].toString(), style: TextStyle(color: accent, fontSize: 11.5, fontWeight: FontWeight.w600)),
                  ],
                ),
              ),
              if (_isRegisteredUser)
                TextButton(
                  onPressed: () => setState(() => _step = 3),
                  child: const Text('Change', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                ),
            ],
          ),
        ),
        const SizedBox(height: 18),

        ...groups.map((grp) {
          final gKey = grp['key'].toString();
          final gLabel = grp['label_en'].toString();
          final opts = (grp['options'] as List?) ?? [];
          final selectedVal = _selections[gKey];
          return Padding(
            padding: const EdgeInsets.only(bottom: 18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  gLabel.toUpperCase(),
                  style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: opts.map((opt) {
                    final oId = opt['id'].toString();
                    final active = selectedVal == oId;
                    return ChoiceChip(
                      label: Text(
                        opt['label_en'].toString(),
                        style: TextStyle(
                          color: active ? const Color(0xFF060A14) : Colors.white,
                          fontWeight: FontWeight.w700,
                          fontSize: 12.5,
                        ),
                      ),
                      selected: active,
                      selectedColor: const Color(0xFF10B981),
                      backgroundColor: const Color(0xFF0F172A),
                      side: BorderSide(color: active ? const Color(0xFF10B981) : const Color(0xFF1E293B)),
                      onSelected: (_) => setState(() => _selections[gKey] = oId),
                    );
                  }).toList(),
                ),
              ],
            ),
          );
        }),

        if (dropdown != null) ...[
          Text(
            dropdown['label_en'].toString().toUpperCase(),
            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1),
          ),
          const SizedBox(height: 8),
          Builder(
            builder: (_) {
              final dropKey = dropdown['key'].toString();
              final allOpts = ((dropdown['options'] as List?) ?? []).cast<Map<String, dynamic>>();
              final q = _courseSearchCtrl.text.trim().toLowerCase();
              final filteredOpts = allOpts.where((o) {
                final txt = '${o['id']} ${o['label']}'.toLowerCase();
                final catOk = switch (_courseCatFilter) {
                  'school' => RegExp(r'lkg|ukg|class_|10th|11th|12th|board|sslc|hsc|primary|middle|high').hasMatch(txt),
                  'college' => RegExp(r'college|semester|b\.e|b\.tech|bsc|ba |bcom|mba|mca|degree|ug|pg').hasMatch(txt),
                  'entrance' => RegExp(r'neet|jee|cuet|clat|gate|cat|entrance').hasMatch(txt),
                  'govt' => RegExp(r'tnpsc|upsc|ssc|rrb|bank|ibps|sbi|tet|trb|police|govt').hasMatch(txt),
                  _ => true,
                };
                return catOk && (q.isEmpty || txt.contains(q));
              }).toList();
              final visibleOpts = filteredOpts.isNotEmpty ? filteredOpts : allOpts;
              final curVal = _selections[dropKey];
              final effectiveVal = visibleOpts.any((o) => o['id'].toString() == curVal)
                  ? curVal
                  : (visibleOpts.isNotEmpty ? visibleOpts.first['id'].toString() : null);

              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (allOpts.length > 5) ...[
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: const [
                        ['all', 'All'],
                        ['school', 'School LKG–12'],
                        ['college', 'College'],
                        ['entrance', 'NEET / JEE'],
                        ['govt', 'TNPSC / Govt'],
                      ].map((pair) {
                        final active = _courseCatFilter == pair[0];
                        return ChoiceChip(
                          label: Text(
                            pair[1],
                            style: TextStyle(
                              color: active ? const Color(0xFF060A14) : Colors.white,
                              fontWeight: FontWeight.w700,
                              fontSize: 11,
                            ),
                          ),
                          selected: active,
                          selectedColor: const Color(0xFF38BDF8),
                          backgroundColor: const Color(0xFF0F172A),
                          side: BorderSide(color: active ? const Color(0xFF38BDF8) : const Color(0xFF1E293B)),
                          onSelected: (_) => setState(() => _courseCatFilter = pair[0]),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _courseSearchCtrl,
                      onChanged: (_) => setState(() {}),
                      style: const TextStyle(color: Colors.white, fontSize: 13),
                      decoration: InputDecoration(
                        prefixIcon: const Icon(LucideIcons.search, size: 16, color: Color(0xFF38BDF8)),
                        hintText: 'Search course (e.g. Class 10, NEET, TNPSC, LKG)...',
                        hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
                        filled: true,
                        fillColor: const Color(0xFF0F172A),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF1E293B))),
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0F172A),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFF1E293B)),
                    ),
                    child: DropdownButtonHideUnderline(
                      child: DropdownButton<String>(
                        value: effectiveVal,
                        dropdownColor: const Color(0xFF111C35),
                        isExpanded: true,
                        style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w600),
                        items: visibleOpts.map((o) {
                          return DropdownMenuItem<String>(
                            value: o['id'].toString(),
                            child: Text(o['label'].toString()),
                          );
                        }).toList(),
                        onChanged: (v) {
                          if (v != null) setState(() => _selections[dropKey] = v);
                        },
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
          const SizedBox(height: 16),
        ],

        if (extraInput != null) ...[
          Text(
            extraInput['label_en'].toString().toUpperCase(),
            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 1),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _extraCtrl,
            style: const TextStyle(color: Colors.white),
            decoration: InputDecoration(
              hintText: extraInput['placeholder']?.toString() ?? '',
              hintStyle: const TextStyle(color: Color(0xFF475569)),
              filled: true,
              fillColor: const Color(0xFF0F172A),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
            ),
          ),
          const SizedBox(height: 16),
        ],

        Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            tilePadding: EdgeInsets.zero,
            title: const Text(
              'Optional: Direct UPI ID (0% Settlement)',
              style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12, fontWeight: FontWeight.w700),
            ),
            iconColor: const Color(0xFF10B981),
            collapsedIconColor: const Color(0xFF64748B),
            children: [
              TextField(
                controller: _upiCtrl,
                style: const TextStyle(color: Colors.white),
                decoration: InputDecoration(
                  labelText: 'Direct UPI ID (0% settlement)',
                  labelStyle: const TextStyle(color: Color(0xFF94A3B8)),
                  filled: true,
                  fillColor: const Color(0xFF0F172A),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                ),
              ),
            ],
          ),
        ),

        const SizedBox(height: 20),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() => _step = _isRegisteredUser ? 3 : 2),
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFF94A3B8),
                side: const BorderSide(color: Color(0xFF334155)),
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              child: const Text('← Back'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: SizedBox(
                height: 52,
                child: ElevatedButton(
                  onPressed: () => setState(() => _step = 5),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  child: const Text('Next: Daily Gemini AI Key →', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14)),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Future<void> _verifyGeminiKey() async {
    final key = _geminiCtrl.text.trim();
    setState(() {
      _verifyingGem = true;
      _gemValid = null;
      _gemVerifyMsg = 'Verifying Gemini API key...';
    });
    try {
      final res = await http
          .post(
            Uri.parse('$_apiBase/api/sia/toolbox/verify-key'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({'geminiApiKey': key}),
          )
          .timeout(const Duration(seconds: 8));
      final data = json.decode(res.body);
      if (mounted) {
        setState(() {
          _gemValid = data['valid'] == true;
          _gemVerifyMsg = (data['message'] ?? data['error'] ?? 'Verification check completed').toString();
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _gemValid = false;
          _gemVerifyMsg = e.toString();
        });
      }
    } finally {
      if (mounted) setState(() => _verifyingGem = false);
    }
  }

  // STEP 5: Daily AI Assistance · Personal Google Gemini API Key (English & தமிழ் Guide)
  Widget _buildGeminiKeyStep() {
    return Column(
      key: const ValueKey('step_gemini_key'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Daily AI · Google Gemini API Key',
          style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900),
        ),
        const SizedBox(height: 6),
        const Text(
          'Add your free Google Gemini API key once so your AISOLOGY account runs unlimited everyday AI tutor, PDF & voice help.',
          style: TextStyle(color: Color(0xFF94A3B8), fontSize: 13, height: 1.4),
        ),
        const SizedBox(height: 14),
        SizedBox(
          height: 50,
          child: ElevatedButton.icon(
            onPressed: () async {
              final uri = Uri.parse('https://aistudio.google.com/apikey');
              await launchUrl(uri, mode: LaunchMode.externalApplication);
            },
            icon: const Icon(LucideIcons.externalLink, size: 18),
            label: const Text('Get Free Gemini API Key Online ↗', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF0EA5E9),
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ),
        const SizedBox(height: 14),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: const Color(0xFF0F172A),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.35)),
          ),
          child: const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('English Method:', style: TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800, fontSize: 12.5)),
              SizedBox(height: 4),
              Text(
                '1. Tap "Get Free Gemini API Key Online ↗" & sign in with Google.\n'
                '2. Tap "Create API Key" and copy your key starting with AIza...\n'
                '3. Paste it below to power everyday AI assistance.',
                style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 12, height: 1.45),
              ),
              SizedBox(height: 10),
              Text('தமிழ் வழிமுறை:', style: TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800, fontSize: 12.5)),
              SizedBox(height: 4),
              Text(
                '1. மேலுள்ள "Get Free Gemini API Key Online ↗" இணைப்பைத் தொட்டு Google கணக்கில் உள்நுழையவும்.\n'
                '2. "Create API Key" பொத்தானை அழுத்தி "AIza..." எனத் தொடங்கும் Key-ஐ Copy செய்யவும்.\n'
                '3. அந்த Key-ஐ கீழே Paste செய்தால் தினசரி AI உதவிகள் உடனே செயல்படும்!',
                style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 12, height: 1.45),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _geminiCtrl,
          style: const TextStyle(color: Colors.white),
          decoration: InputDecoration(
            labelText: 'Paste Gemini API Key (AIza...)',
            labelStyle: const TextStyle(color: Color(0xFF94A3B8)),
            hintText: 'AIzaSy...',
            hintStyle: const TextStyle(color: Color(0xFF475569)),
            filled: true,
            fillColor: const Color(0xFF0F172A),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
            suffixIcon: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextButton(
                  onPressed: _verifyingGem ? null : _verifyGeminiKey,
                  child: _verifyingGem
                      ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF34D399)))
                      : const Text('Verify ✓', style: TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800, fontSize: 12)),
                ),
                IconButton(
                  tooltip: 'Paste from clipboard',
                  icon: const Icon(LucideIcons.clipboardPaste, color: Color(0xFF10B981), size: 18),
                  onPressed: () async {
                    final data = await Clipboard.getData(Clipboard.kTextPlain);
                    if (data?.text != null && data!.text!.trim().isNotEmpty) {
                      setState(() {
                        _geminiCtrl.text = data.text!.trim();
                        _gemValid = null;
                        _gemVerifyMsg = '';
                      });
                    }
                  },
                ),
              ],
            ),
          ),
        ),
        if (_gemVerifyMsg.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            _gemValid == true ? '✅ $_gemVerifyMsg' : (_gemValid == false ? '⚠️ $_gemVerifyMsg' : _gemVerifyMsg),
            style: TextStyle(
              color: _gemValid == true
                  ? const Color(0xFF34D399)
                  : (_gemValid == false ? const Color(0xFFFB7185) : const Color(0xFF94A3B8)),
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
        const SizedBox(height: 18),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() => _step = 4),
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFF94A3B8),
                side: const BorderSide(color: Color(0xFF334155)),
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              child: const Text('← Back'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: SizedBox(
                height: 52,
                child: ElevatedButton(
                  onPressed: _saving ? null : () => _saveOnboarding(requireGemini: true),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  child: _saving
                      ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('Save Key & Set App PIN →', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5)),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        TextButton(
          onPressed: _saving ? null : () => _saveOnboarding(requireGemini: false),
          child: const Text(
            'Skip for now (Add later in Profile Setup) →',
            style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12.5, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    );
  }

  Widget _buildNextStepsStep() {
    final role = _currentRole;
    return Column(
      key: const ValueKey('next_steps_step'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: [const Color(0xFF10B981).withValues(alpha: 0.2), const Color(0xFF0F172A)],
            ),
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.45)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(LucideIcons.circleCheckBig, color: Color(0xFF10B981), size: 22),
                  SizedBox(width: 8),
                  Text('ONBOARDING COMPLETE!', style: TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.w900, fontSize: 12, letterSpacing: 1)),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Ready in ${role['title_en']}',
                style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w900),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        ..._nextSteps.map((s) {
          return Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text((s['title_en'] ?? '').toString(), style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                Text((s['desc_en'] ?? '').toString(), style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12.5)),
                const SizedBox(height: 10),
                Align(
                  alignment: Alignment.centerRight,
                  child: ElevatedButton.icon(
                    onPressed: () => _launchNextStep(s),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF10B981),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    icon: const Icon(LucideIcons.arrowRight, size: 15),
                    label: const Text('Open Now', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12.5)),
                  ),
                ),
              ],
            ),
          );
        }),
        const SizedBox(height: 10),
        SizedBox(
          height: 52,
          child: OutlinedButton(
            onPressed: () => context.go('/home'),
            style: OutlinedButton.styleFrom(
              foregroundColor: Colors.white,
              side: const BorderSide(color: Color(0xFF334155)),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            ),
            child: const Text('Enter AISOLOGY Home →', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
          ),
        ),
      ],
    );
  }
}
