import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:go_router/go_router.dart';
import '../../../core/env.dart';
import '../../../core/mode_switch_helper.dart';
import '../../../core/session_lock.dart';
import '../../auth/providers/auth_provider.dart';
import '../../teacho/services/tuto_oci_service.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;
  static const _secureStorage = FlutterSecureStorage();

  // Field editing states
  final TextEditingController _nameController = TextEditingController();
  final TextEditingController _locationController = TextEditingController();
  final TextEditingController _upiController = TextEditingController();
  final TextEditingController _apiKeyController = TextEditingController();
  final TextEditingController _pinOtpController = TextEditingController();
  final TextEditingController _newPinController = TextEditingController();
  final TextEditingController _confirmPinController = TextEditingController();

  bool _editingName = false;
  bool _editingLocation = false;
  bool _editingUpi = false;
  bool _editingGemini = false;

  bool _isSavingName = false;
  bool _isSavingLocation = false;
  bool _isSavingUpi = false;
  bool _isSavingGemini = false;
  bool _uploadingAvatar = false;
  bool _pinLockEnabled = true;
  bool _hasPin = false;
  bool _pinOtpRequested = false;
  bool _pinSecurityUnlocked = false;
  String? _pinSecurityTicket;
  String? _pinWaDeepLink;
  bool _pinOtpBusy = false;
  bool _tgLinked = false;
  bool _tgHourlyAlerts = true;
  bool _tgDailyAlerts = true;
  bool _tgBusy = false;
  String _tgConnectUrl = 'https://t.me/Aishleetech_bot';
  String _tgUsername = '';
  String _tgTrackLabel = 'class_10';
  int _tgUnlockedDay = 1;

  String _nameState = 'User';
  String _usernameState = '';
  String _avatarUrl = '';
  String _locationState = 'Tamil Nadu, India';
  String _upiState = '';
  String _geminiState = '';
  String _categoryState = 'Student';
  bool _isLoading = true;

  // Focused Ages 3–25 Education & Admissions Categories matching Webapp
  final List<Map<String, dynamic>> _userCategories = [
    {
      'key': 'Student',
      'label': 'Student / Youth (Ages 3–25)',
      'badge': '🎓 TutO & Exams',
      'desc': 'LKG–12, College, NEET/JEE, TNPSC & Daily 300×8 Lessons',
      'path': '/teacho',
      'color': const Color(0xFF38BDF8),
    },
    {
      'key': 'Parent',
      'label': 'Parent / Guardian',
      'badge': '👨‍👩‍👧 Family Study',
      'desc': 'Track child daily attendance, tests & age 3–25 admissions',
      'path': '/home',
      'color': const Color(0xFF10B981),
    },
    {
      'key': 'Teacher',
      'label': 'Teacher / Coach',
      'badge': '📚 Coach Studio',
      'desc': 'Assign daily study plans, quizzes & mentor learners',
      'path': '/teacho',
      'color': const Color(0xFFF59E0B),
    },
    {
      'key': 'Counselor',
      'label': 'Admissions Counselor',
      'badge': '🧭 Admissions',
      'desc': 'TNEA / NEET / JoSAA cutoffs, college selection & scholarships',
      'path': '/admissions',
      'color': const Color(0xFFA78BFA),
    },
    {
      'key': 'Admin',
      'label': 'Education Admin',
      'badge': '👑 Admin Studio',
      'desc': 'Curriculum, course catalog & student submissions',
      'path': '/admin',
      'color': const Color(0xFFF43F5E),
    },
  ];

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 3, vsync: this);
    _loadProfile();
  }

  @override
  void dispose() {
    _tabController.dispose();
    _nameController.dispose();
    _locationController.dispose();
    _upiController.dispose();
    _apiKeyController.dispose();
    _pinOtpController.dispose();
    _newPinController.dispose();
    _confirmPinController.dispose();
    super.dispose();
  }

  Future<void> _loadProfile() async {
    setState(() => _isLoading = true);
    try {
      final user = ref.read(currentUserProvider);
      final phone = user?.phone ?? '';
      final prefs = await SharedPreferences.getInstance();
      _pinLockEnabled = prefs.getBool('supro_pin_lock_enabled') ?? true;
      _avatarUrl = prefs.getString('user_avatar_url') ?? '';

      // Secure storage Gemini key
      final savedSecKey = await _secureStorage.read(key: 'gemini_api_key') ??
          await _secureStorage.read(key: 'gemini-api-key');
      if (savedSecKey != null && savedSecKey.isNotEmpty) {
        _geminiState = savedSecKey;
        _apiKeyController.text = savedSecKey;
      }
      if (phone.isNotEmpty) _loadTelegramAlerts(phone);

      if (phone.isNotEmpty) {
        final clean10 = phone.replaceAll(RegExp(r'\D'), '').sliceLast10();
        _usernameState = clean10;
        final res = await http.get(Uri.parse('${AppEnv.apiUrl}/api/auth/check?phone=$clean10')).timeout(const Duration(seconds: 6));
        if (res.statusCode == 200) {
          final data = json.decode(res.body);
          if (data is Map && data['exists'] == true) {
            _nameState = data['name'] ?? data['full_name'] ?? 'User';
            _nameController.text = _nameState;
            _usernameState = (data['username'] ?? clean10).toString();
            _locationState = (data['full_address'] ?? data['location'] ?? 'Tamil Nadu, India').toString();
            _locationController.text = _locationState;
            _upiState = data['upi_id'] ?? '';
            _upiController.text = _upiState;
            _categoryState = data['category'] ?? user?.category ?? 'Traveller';
            _avatarUrl = (data['avatar_url'] ?? _avatarUrl).toString();
            _hasPin = data['has_pin'] == true;
            _pinLockEnabled = data['pin_lock_enabled'] != false;
            await prefs.setBool('supro_pin_lock_enabled', _pinLockEnabled);
            if (_avatarUrl.isNotEmpty) await prefs.setString('user_avatar_url', _avatarUrl);

            final srvKey = (data['gemini_api_key'] ?? '').toString().trim();
            if (srvKey.isNotEmpty) {
              _geminiState = srvKey;
              _apiKeyController.text = srvKey;
            }

            // Sync session
            ref.read(whatsAppSessionProvider.notifier).updateFromApiData(Map<String, dynamic>.from(data));
          }
        }
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _saveField(String field, String value, Function(bool) setSaving, Function(bool) setEditing, Function(String) updateLocal) async {
    setSaving(true);
    try {
      final user = ref.read(currentUserProvider);
      final phone = user?.phone ?? '';
      final cleanVal = value.trim();

      final res = await http.post(
        Uri.parse('${AppEnv.apiUrl}/api/profile/update'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': phone,
          field: cleanVal,
        }),
      ).timeout(const Duration(seconds: 6));

      if (res.statusCode == 200) {
        updateLocal(cleanVal);
        setEditing(false);
        if (field == 'gemini_api_key') {
          await _secureStorage.write(key: 'gemini_api_key', value: cleanVal);
        }
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              backgroundColor: const Color(0xFF10B981),
              content: Text('$field updated successfully!'),
            ),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(backgroundColor: Colors.redAccent, content: Text('Failed to update: $e')),
        );
      }
    } finally {
      if (mounted) setSaving(false);
    }
  }

  void _showCategoryPicker() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF0D1526),
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        return DraggableScrollableSheet(
          initialChildSize: 0.75,
          maxChildSize: 0.9,
          minChildSize: 0.5,
          expand: false,
          builder: (_, controller) {
            return Padding(
              padding: const EdgeInsets.all(20.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(color: const Color(0xFF334155), borderRadius: BorderRadius.circular(2)),
                    ),
                  ),
                  const SizedBox(height: 16),
                  const Text(
                    'Select Ecosystem Category',
                    style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Switching role dynamically guides your home dashboard and active module.',
                    style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                  ),
                  const SizedBox(height: 16),
                  Expanded(
                    child: ListView.builder(
                      controller: controller,
                      itemCount: _userCategories.length,
                      itemBuilder: (itemCtx, idx) {
                        final cat = _userCategories[idx];
                        final isSelected = cat['key'].toString().toLowerCase() == _categoryState.toLowerCase();

                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          decoration: BoxDecoration(
                            color: isSelected ? (cat['color'] as Color).withValues(alpha: 0.15) : const Color(0xFF0F172A),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(
                              color: isSelected ? (cat['color'] as Color) : const Color(0xFF1E293B),
                              width: isSelected ? 1.5 : 1.0,
                            ),
                          ),
                          child: ListTile(
                            onTap: () async {
                              final router = GoRouter.of(context);
                              Navigator.pop(itemCtx);
                              final newCat = cat['key'] as String;
                              final targetPath = cat['path'] as String;
                              final phone = ref.read(currentUserProvider)?.phone ?? '';
                              if (newCat != 'Admin' && phone.length >= 10) {
                                final roleId = ModeSwitchHelper.mapCategoryToCanonicalRole(newCat);
                                final switchRes = await ModeSwitchHelper.switchMode(
                                  this.context,
                                  ref,
                                  phone: phone,
                                  targetRoleId: roleId,
                                  categoryHint: newCat,
                                );
                                if (switchRes == null || switchRes['switched'] != true) {
                                  return;
                                }
                              } else {
                                await ref.read(ociAuthStateProvider.notifier).updateCategory(newCat);
                                await _saveField(
                                  'main_category',
                                  newCat,
                                  (_) {},
                                  (_) {},
                                  (v) => setState(() => _categoryState = v),
                                );
                              }
                              if (mounted) setState(() => _categoryState = newCat);
                              final prefs = await SharedPreferences.getInstance();
                              await prefs.setString('selected_module', targetPath);
                              if (mounted) router.go(targetPath);
                            },
                            title: Row(
                              children: [
                                Text(
                                  cat['badge'],
                                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  cat['label'],
                                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                                ),
                              ],
                            ),
                            subtitle: Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Text(
                                cat['desc'],
                                style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                              ),
                            ),
                            trailing: isSelected
                                ? const Icon(LucideIcons.checkCircle2, color: Color(0xFF10B981), size: 20)
                                : const Icon(LucideIcons.chevronRight, color: Color(0xFF64748B), size: 18),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  String _formatPhone(String raw) {
    String clean = raw.replaceAll(RegExp(r'\D'), '');
    if (clean.startsWith('91') && clean.length == 12) clean = clean.substring(2);
    if (clean.length == 10) return '+91 ${clean.substring(0, 5)} ${clean.substring(5)}';
    return raw;
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(currentUserProvider);
    final rawPhone = user?.phone ?? '6381029380';
    final displayPhone = _formatPhone(rawPhone);
    final sessionState = ref.watch(whatsAppSessionProvider);
    final isAdmin = ['Admin', 'admin'].contains(user?.role) ||
        rawPhone.contains('6381029380') ||
        _categoryState.toLowerCase() == 'admin';

    if (_isLoading) {
      return const Scaffold(
        backgroundColor: Color(0xFF0A0F1E),
        body: Center(child: CircularProgressIndicator(color: Color(0xFF10B981))),
      );
    }

    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D1526),
        elevation: 0,
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('AISOLOGY Profile & Settings', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16.5)),
            Text('The Study of Super-Intelligence · aisology.win · Aishlee Technology', style: TextStyle(color: Color(0xFF34D399), fontSize: 10)),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(LucideIcons.logOut, color: Color(0xFFEF4444), size: 18),
            tooltip: 'Sign Out',
            onPressed: () async {
              final router = GoRouter.of(context);
              await ref.read(authControllerProvider.notifier).signOut();
              if (mounted) router.go('/login');
            },
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          indicatorColor: const Color(0xFF10B981),
          labelColor: const Color(0xFF10B981),
          unselectedLabelColor: const Color(0xFF94A3B8),
          tabs: const [
            Tab(icon: Icon(LucideIcons.user, size: 16), text: 'Account'),
            Tab(icon: Icon(LucideIcons.qrCode, size: 16), text: 'Digital ID'),
            Tab(icon: Icon(LucideIcons.shield, size: 16), text: 'CRM & Admin'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabController,
        children: [
          _buildAccountTab(displayPhone, rawPhone, sessionState, isAdmin),
          _buildDigitalIdTab(displayPhone, rawPhone),
          _buildCrmSettingsTab(sessionState, isAdmin),
        ],
      ),
    );
  }

  Widget _buildAccountTab(String displayPhone, String rawPhone, WhatsAppSessionState sessionState, bool isAdmin) {
    final catInfo = _userCategories.firstWhere(
      (c) => c['key'].toString().toLowerCase() == _categoryState.toLowerCase(),
      orElse: () => _userCategories[0],
    );

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Profile Header Card
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: const Color(0xFF0D1526),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Row(
              children: [
                GestureDetector(
                  onTap: _uploadingAvatar ? null : _showAvatarPickerSheet,
                  child: Stack(
                    alignment: Alignment.bottomRight,
                    children: [
                      Container(
                        width: 70,
                        height: 70,
                        decoration: BoxDecoration(
                          color: (catInfo['color'] as Color).withValues(alpha: 0.15),
                          borderRadius: BorderRadius.circular(18),
                          border: Border.all(color: (catInfo['color'] as Color), width: 1.5),
                          image: _avatarUrl.isNotEmpty
                              ? DecorationImage(image: NetworkImage(_avatarUrl), fit: BoxFit.cover)
                              : null,
                        ),
                        child: _uploadingAvatar
                            ? const Center(child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF10B981)))
                            : (_avatarUrl.isEmpty
                                ? Center(
                                    child: Text(
                                      _nameState.isNotEmpty ? _nameState[0].toUpperCase() : 'U',
                                      style: TextStyle(
                                        color: catInfo['color'] as Color,
                                        fontWeight: FontWeight.w900,
                                        fontSize: 28,
                                      ),
                                    ),
                                  )
                                : null),
                      ),
                      Container(
                        padding: const EdgeInsets.all(4),
                        decoration: const BoxDecoration(
                          color: Color(0xFF10B981),
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(LucideIcons.camera, color: Colors.white, size: 11),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (_editingName)
                        Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: _nameController,
                                style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.bold),
                                decoration: InputDecoration(
                                  isDense: true,
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  filled: true,
                                  fillColor: const Color(0xFF0F172A),
                                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                            ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF10B981),
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                              ),
                              onPressed: _isSavingName
                                  ? null
                                  : () => _saveField('full_name', _nameController.text, (s) => setState(() => _isSavingName = s), (s) => setState(() => _editingName = s), (v) => setState(() => _nameState = v)),
                              child: const Text('Save', style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold)),
                            ),
                          ],
                        )
                      else
                        Row(
                          children: [
                            Flexible(
                              child: Text(
                                _nameState,
                                style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.bold),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            IconButton(
                              icon: const Icon(LucideIcons.pencil, color: Color(0xFF94A3B8), size: 14),
                              onPressed: () => setState(() => _editingName = true),
                            ),
                          ],
                        ),
                      Text(
                        _usernameState.isNotEmpty ? '$displayPhone · @$_usernameState' : displayPhone,
                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          GestureDetector(
                            onTap: _showCategoryPicker,
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: (catInfo['color'] as Color).withValues(alpha: 0.15),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: (catInfo['color'] as Color).withValues(alpha: 0.4)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(catInfo['badge'], style: const TextStyle(fontSize: 12)),
                                  const SizedBox(width: 4),
                                  Text(
                                    catInfo['label'],
                                    style: TextStyle(color: catInfo['color'] as Color, fontWeight: FontWeight.bold, fontSize: 11),
                                  ),
                                  const SizedBox(width: 4),
                                  Icon(LucideIcons.arrowRightLeft, color: catInfo['color'] as Color, size: 10),
                                ],
                              ),
                            ),
                          ),
                          if (_categoryState.toLowerCase() != 'admin')
                            GestureDetector(
                              onTap: () {
                                final phone = ref.read(currentUserProvider)?.phone ?? '';
                                final roleId = ModeSwitchHelper.mapCategoryToCanonicalRole(_categoryState);
                                ModeSwitchHelper.switchMode(
                                  context,
                                  ref,
                                  phone: phone,
                                  targetRoleId: roleId,
                                  categoryHint: _categoryState,
                                  forceEditSpecialInputs: true,
                                );
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF0F172A),
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(color: const Color(0xFF334155)),
                                ),
                                child: const Text(
                                  'Edit Mode Details',
                                  style: TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w700, fontSize: 10.5),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 20),

          // 24-Hour WhatsApp Session Card
          _buildLiveWhatsAppCard(sessionState, rawPhone),

          const SizedBox(height: 20),

          // Details List Card
          Container(
            decoration: BoxDecoration(
              color: const Color(0xFF0D1526),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Column(
              children: [
                _buildFieldRow(
                  icon: LucideIcons.mapPin,
                  title: 'Location',
                  value: _locationState,
                  isEditing: _editingLocation,
                  controller: _locationController,
                  isSaving: _isSavingLocation,
                  onEdit: () => setState(() => _editingLocation = true),
                  onCancel: () => setState(() => _editingLocation = false),
                  onSave: () => _saveField('location', _locationController.text, (s) => setState(() => _isSavingLocation = s), (s) => setState(() => _editingLocation = s), (v) => setState(() => _locationState = v)),
                ),
                const Divider(color: Color(0xFF1E293B), height: 1),
                _buildFieldRow(
                  icon: LucideIcons.creditCard,
                  title: 'UPI ID (Instant Settlements)',
                  value: _upiState.isNotEmpty ? _upiState : 'Not added yet',
                  isEditing: _editingUpi,
                  controller: _upiController,
                  isSaving: _isSavingUpi,
                  onEdit: () => setState(() => _editingUpi = true),
                  onCancel: () => setState(() => _editingUpi = false),
                  onSave: () => _saveField('upi_id', _upiController.text, (s) => setState(() => _isSavingUpi = s), (s) => setState(() => _editingUpi = s), (v) => setState(() => _upiState = v)),
                ),
                const Divider(color: Color(0xFF1E293B), height: 1),
                _buildFieldRow(
                  icon: LucideIcons.sparkles,
                  title: 'Gemini AI Studio Key',
                  value: _geminiState.isNotEmpty ? '••••••••••••••••••••••••••••••••' : 'Add custom API key',
                  isEditing: _editingGemini,
                  controller: _apiKeyController,
                  isSaving: _isSavingGemini,
                  isPassword: true,
                  onEdit: () => setState(() => _editingGemini = true),
                  onCancel: () => setState(() => _editingGemini = false),
                  onSave: () => _saveField('gemini_api_key', _apiKeyController.text, (s) => setState(() => _isSavingGemini = s), (s) => setState(() => _editingGemini = s), (v) => setState(() => _geminiState = v)),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'EN: Open AI Studio ↗ → Create API Key → Paste AIza...\nதமிழ்: இணைப்பைத் தொட்டு Create API Key தட்டி AIza... Paste செய்யவும்.',
                              style: TextStyle(color: Colors.white.withValues(alpha: 0.65), fontSize: 11, height: 1.4),
                            ),
                          ),
                          const SizedBox(width: 8),
                          TextButton(
                            onPressed: () => launchUrl(
                              Uri.parse('https://aistudio.google.com/apikey'),
                              mode: LaunchMode.externalApplication,
                            ),
                            child: const Text('Get Key ↗', style: TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.bold, fontSize: 11.5)),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const Divider(color: Color(0xFF1E293B), height: 1),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  child: Row(
                    children: [
                      const Icon(LucideIcons.navigation, color: Color(0xFF38BDF8), size: 15),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          '1-Click GPS Area, District & Address Sync',
                          style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5, fontWeight: FontWeight.w600),
                        ),
                      ),
                      TextButton(
                        onPressed: _fetchAndSaveCurrentAddress,
                        child: const Text('Fetch GPS', style: TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.bold, fontSize: 11.5)),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 20),

          // Class-Wise Free Telegram Alerts Card
          _buildTelegramAlertsCard(rawPhone),

          const SizedBox(height: 18),

          // App PIN Lock & WhatsApp OTP PIN Edit Settings Card
          _buildPinSecurityCard(rawPhone),

          const SizedBox(height: 40),
        ],
      ),
    );
  }

  Widget _buildLiveWhatsAppCard(WhatsAppSessionState sessionState, String rawPhone) {
    final active = sessionState.isSessionActive;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: const Color(0xFF0D1526),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: active ? const Color(0xFF10B981).withValues(alpha: 0.3) : const Color(0xFFF59E0B).withValues(alpha: 0.3),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFF10B981).withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(LucideIcons.messageSquare, color: Color(0xFF10B981), size: 18),
                  ),
                  const SizedBox(width: 10),
                  const Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('WHATSAPP 24H LIVE WINDOW', style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold, letterSpacing: 0.5)),
                      Text('Meta Cloud API & Alerts', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 10)),
                    ],
                  ),
                ],
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: active ? const Color(0xFF10B981).withValues(alpha: 0.15) : const Color(0xFFF59E0B).withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: active ? const Color(0xFF10B981) : const Color(0xFFF59E0B)),
                ),
                child: Row(
                  children: [
                    CircleAvatar(radius: 3, backgroundColor: active ? const Color(0xFF10B981) : const Color(0xFFF59E0B)),
                    const SizedBox(width: 4),
                    Text(
                      active ? 'ACTIVE' : 'EXPIRED',
                      style: TextStyle(
                        color: active ? const Color(0xFF10B981) : const Color(0xFFF59E0B),
                        fontWeight: FontWeight.bold,
                        fontSize: 10,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              const Icon(LucideIcons.clock, color: Color(0xFF10B981), size: 14),
              const SizedBox(width: 8),
              Text(
                active ? 'Time remaining: ${sessionState.formattedRemaining}' : 'Window expired - WhatsApp Sync required',
                style: TextStyle(
                  color: active ? const Color(0xFF10B981) : const Color(0xFFF59E0B),
                  fontWeight: FontWeight.bold,
                  fontSize: 12,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: sessionState.progressFraction,
              backgroundColor: const Color(0xFF1E293B),
              valueColor: AlwaysStoppedAnimation<Color>(active ? const Color(0xFF10B981) : const Color(0xFFF59E0B)),
              minHeight: 6,
            ),
          ),
          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF10B981),
                padding: const EdgeInsets.symmetric(vertical: 11),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              onPressed: () async {
                final clean = rawPhone.replaceAll(RegExp(r'\D'), '');
                final msg = Uri.encodeComponent('SuprO 24h Daily Sync for +91$clean 🔔');
                final url = Uri.parse('https://wa.me/${AppEnv.wabaPhone}?text=$msg');
                if (await canLaunchUrl(url)) {
                  await launchUrl(url, mode: LaunchMode.externalApplication);
                  await ref.read(whatsAppSessionProvider.notifier).renewSessionLocal24Hours();
                }
              },
              icon: const Icon(LucideIcons.refreshCw, color: Colors.black, size: 14),
              label: const Text('24h Daily Keep-Alive Sync', style: TextStyle(color: Colors.black, fontWeight: FontWeight.bold, fontSize: 12)),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFieldRow({
    required IconData icon,
    required String title,
    required String value,
    required bool isEditing,
    required TextEditingController controller,
    required bool isSaving,
    required VoidCallback onEdit,
    required VoidCallback onCancel,
    required VoidCallback onSave,
    bool isPassword = false,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 14.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, color: const Color(0xFF10B981), size: 16),
              const SizedBox(width: 8),
              Text(title, style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11, fontWeight: FontWeight.bold)),
            ],
          ),
          const SizedBox(height: 8),
          if (isEditing)
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: controller,
                    obscureText: isPassword,
                    style: const TextStyle(color: Colors.white, fontSize: 13),
                    decoration: InputDecoration(
                      isDense: true,
                      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      filled: true,
                      fillColor: const Color(0xFF0F172A),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton(
                  icon: isSaving ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF10B981))) : const Icon(LucideIcons.check, color: Color(0xFF10B981), size: 18),
                  onPressed: isSaving ? null : onSave,
                ),
                IconButton(
                  icon: const Icon(LucideIcons.x, color: Color(0xFFEF4444), size: 18),
                  onPressed: onCancel,
                ),
              ],
            )
          else
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(value, style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.bold)),
                ),
                GestureDetector(
                  onTap: () {
                    controller.text = value == 'Not added yet' || value == 'Add custom API key' ? '' : value;
                    onEdit();
                  },
                  child: const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    child: Text('Edit', style: TextStyle(color: Color(0xFF10B981), fontSize: 12, fontWeight: FontWeight.bold)),
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _buildDigitalIdTab(String displayPhone, String rawPhone) {
    final upiId = _upiState.isNotEmpty ? _upiState : '${rawPhone.replaceAll(RegExp(r'\D'), '')}@upi';
    final qrData = 'upi://pay?pa=$upiId&pn=${Uri.encodeComponent(_nameState)}';

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20.0),
      child: Column(
        children: [
          // Holographic Digital ID Card
          Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF0F172A), Color(0xFF1E293B)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.5), width: 1.5),
              boxShadow: [
                BoxShadow(
                  color: const Color(0xFF10B981).withValues(alpha: 0.15),
                  blurRadius: 20,
                  spreadRadius: 2,
                )
              ],
            ),
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Row(
                      children: [
                        Icon(LucideIcons.sparkles, color: Color(0xFF10B981), size: 20),
                        SizedBox(width: 8),
                        Text('SuprO VERIFIED ID', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14, letterSpacing: 1.2)),
                      ],
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: const Color(0xFF10B981).withValues(alpha: 0.2),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        _categoryState.toUpperCase(),
                        style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.bold, fontSize: 10),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 24),
                // QR Container
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: QrImageView(
                    data: qrData,
                    version: QrVersions.auto,
                    size: 160.0,
                  ),
                ),
                const SizedBox(height: 20),
                Text(_nameState, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 18)),
                const SizedBox(height: 4),
                Text(displayPhone, style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 13)),
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0A0F1E),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFF334155)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text('UPI: $upiId', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                      const SizedBox(width: 6),
                      GestureDetector(
                        onTap: () {
                          Clipboard.setData(ClipboardData(text: upiId));
                          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('UPI ID copied to clipboard!')));
                        },
                        child: const Icon(LucideIcons.copy, color: Color(0xFF10B981), size: 12),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCrmSettingsTab(WhatsAppSessionState sessionState, bool isAdmin) {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Workspace & CRM Controls', style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold)),
          const SizedBox(height: 6),
          const Text('Manage WhatsApp Cloud API connectivity, security credentials and admin tools.', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
          const SizedBox(height: 20),

          // WhatsApp Meta Cloud Status Card
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: const Color(0xFF0D1526),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Row(
                  children: [
                    Icon(LucideIcons.plugZap, color: Color(0xFF10B981), size: 18),
                    SizedBox(width: 10),
                    Text('WhatsApp Business Cloud API', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14)),
                  ],
                ),
                const SizedBox(height: 12),
                const Text('WABA Number: +91 63810 29380', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
                const Text('Webhook URL: https://api.aisology.win/api/webhooks/whatsapp', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: const Color(0xFF10B981).withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: const Row(
                        children: [
                          CircleAvatar(radius: 3, backgroundColor: Color(0xFF10B981)),
                          SizedBox(width: 5),
                          Text('Meta Cloud API Live', style: TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.bold, fontSize: 10)),
                        ],
                      ),
                    ),
                    const Spacer(),
                    TextButton.icon(
                      onPressed: () => context.push('/tuto_admin'),
                      icon: const Icon(LucideIcons.graduationCap, size: 14, color: Color(0xFF10B981)),
                      label: const Text('Open TutO Studio', style: TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.bold, fontSize: 11)),
                    ),
                  ],
                ),
              ],
            ),
          ),

          const SizedBox(height: 16),

          // Official Aisology Email Contacts Card
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: const Color(0xFF0D1526),
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Row(
                  children: [
                    Icon(LucideIcons.mail, color: Color(0xFF38BDF8), size: 18),
                    SizedBox(width: 10),
                    Text('Official Contacts (aisology.win)', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14)),
                  ],
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ActionChip(
                      backgroundColor: const Color(0xFF0F172A),
                      side: const BorderSide(color: Color(0xFF334155)),
                      label: const Text(AppEnv.supportEmail, style: TextStyle(color: Color(0xFF38BDF8), fontSize: 11)),
                      onPressed: () => launchUrl(Uri.parse('mailto:${AppEnv.supportEmail}'), mode: LaunchMode.externalApplication),
                    ),
                    ActionChip(
                      backgroundColor: const Color(0xFF0F172A),
                      side: const BorderSide(color: Color(0xFF334155)),
                      label: const Text(AppEnv.partnersEmail, style: TextStyle(color: Color(0xFF10B981), fontSize: 11)),
                      onPressed: () => launchUrl(Uri.parse('mailto:${AppEnv.partnersEmail}'), mode: LaunchMode.externalApplication),
                    ),
                    ActionChip(
                      backgroundColor: const Color(0xFF0F172A),
                      side: const BorderSide(color: Color(0xFF334155)),
                      label: const Text(AppEnv.grievanceEmail, style: TextStyle(color: Color(0xFFF59E0B), fontSize: 11)),
                      onPressed: () => launchUrl(Uri.parse('mailto:${AppEnv.grievanceEmail}'), mode: LaunchMode.externalApplication),
                    ),
                  ],
                ),
              ],
            ),
          ),

          const SizedBox(height: 16),

          if (isAdmin)
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF10B981),
                padding: const EdgeInsets.symmetric(vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              onPressed: () => context.push('/admin'),
              icon: const Icon(LucideIcons.shield, color: Colors.black, size: 18),
              label: const Center(child: Text('Open Master Admin Portal', style: TextStyle(color: Colors.black, fontWeight: FontWeight.bold, fontSize: 13))),
            ),
        ],
      ),
    );
  }

  void _showAvatarPickerSheet() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF0D1526),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('Update Profile Photo', style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
              const SizedBox(height: 14),
              ListTile(
                leading: const Icon(LucideIcons.camera, color: Color(0xFF38BDF8)),
                title: const Text('Take Photo with Camera', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAvatar(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(LucideIcons.image, color: Color(0xFF10B981)),
                title: const Text('Upload Photo from Gallery', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAvatar(ImageSource.gallery);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _pickAvatar(ImageSource source) async {
    try {
      final picker = ImagePicker();
      final picked = await picker.pickImage(source: source, maxWidth: 1024, maxHeight: 1024, imageQuality: 85);
      if (picked == null) return;
      final phone = ref.read(currentUserProvider)?.phone ?? '';
      if (mounted) setState(() => _uploadingAvatar = true);
      final url = await ref.read(authControllerProvider.notifier).uploadProfilePhoto(phone: phone, filePath: picked.path);
      if (mounted) {
        setState(() {
          _avatarUrl = url;
          _uploadingAvatar = false;
        });
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(backgroundColor: Color(0xFF10B981), content: Text('Profile photo updated!')));
      }
    } catch (e) {
      if (mounted) {
        setState(() => _uploadingAvatar = false);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(backgroundColor: Colors.redAccent, content: Text('$e')));
      }
    }
  }

  Future<void> _fetchAndSaveCurrentAddress() async {
    try {
      final perm = await Geolocator.requestPermission();
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return;
      final pos = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.medium)).timeout(const Duration(seconds: 8));
      final phone = ref.read(currentUserProvider)?.phone ?? '';
      final res = await http.post(
        Uri.parse('${AppEnv.apiUrl}/api/family/quick-setup'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({'phone': phone, 'latitude': pos.latitude, 'longitude': pos.longitude}),
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = json.decode(res.body) as Map<String, dynamic>;
        final addr = (data['geo']?['full_address'] ?? data['geo']?['location_label'] ?? '').toString();
        if (addr.isNotEmpty && mounted) {
          setState(() {
            _locationState = addr;
            _locationController.text = addr;
          });
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(backgroundColor: Color(0xFF10B981), content: Text('Complete address fetched & saved!')));
        }
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(backgroundColor: Colors.redAccent, content: Text('$e')));
    }
  }

  Future<void> _loadTelegramAlerts(String phone) async {
    final data = await TutoOciService.fetchTelegramAlertSettings(phone);
    if (!mounted || data == null) return;
    final settings = (data['settings'] is Map) ? Map<String, dynamic>.from(data['settings'] as Map) : <String, dynamic>{};
    setState(() {
      _tgLinked = data['telegram_linked'] == true;
      _tgUsername = data['telegram_username']?.toString() ?? '';
      _tgConnectUrl = data['connect_url']?.toString() ?? 'https://t.me/Aishleetech_bot';
      _tgHourlyAlerts = settings['tg_hourly_alerts'] != false;
      _tgDailyAlerts = settings['tg_daily_alerts'] != false;
      _tgTrackLabel = settings['academic_class']?.toString() ?? 'class_10';
      _tgUnlockedDay = int.tryParse('${settings['unlocked_day'] ?? 1}') ?? 1;
    });
  }

  Widget _buildTelegramAlertsCard(String rawPhone) {
    final connectUrl = _tgConnectUrl.isNotEmpty
        ? _tgConnectUrl
        : (rawPhone.isNotEmpty ? 'https://t.me/Aishleetech_bot?start=link_${rawPhone.sliceLast10()}' : 'https://t.me/Aishleetech_bot');
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: const Color(0xFF0D1526),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(LucideIcons.bellRing, color: Color(0xFF38BDF8), size: 18),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'CLASS-WISE TELEGRAM STUDY ALERTS (₹0)',
                  style: TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w800, letterSpacing: 0.4),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: (_tgLinked ? const Color(0xFF10B981) : const Color(0xFFF59E0B)).withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  _tgLinked ? (_tgUsername.isNotEmpty ? '@$_tgUsername' : 'Linked') : 'Connect',
                  style: TextStyle(
                    color: _tgLinked ? const Color(0xFF34D399) : const Color(0xFFFBBF24),
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'Active Track: $_tgTrackLabel · Day $_tgUnlockedDay/365 · Free @Aishleetech_bot nudges when an hour slot or daily plan is pending.',
            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
          ),
          const SizedBox(height: 10),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _tgHourlyAlerts,
            activeThumbColor: const Color(0xFF10B981),
            title: const Text('Hourly Pending Slot Alerts (07:00–21:00)', style: TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w700)),
            onChanged: (v) async {
              setState(() => _tgHourlyAlerts = v);
              await TutoOciService.updateTelegramAlertSettings(
                phone: rawPhone,
                tgAlertsEnabled: v || _tgDailyAlerts,
                tgHourlyAlerts: v,
                tgDailyAlerts: _tgDailyAlerts,
              );
            },
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _tgDailyAlerts,
            activeThumbColor: const Color(0xFF10B981),
            title: const Text('Daily 21:00 Night Catch-Up Checklist', style: TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w700)),
            onChanged: (v) async {
              setState(() => _tgDailyAlerts = v);
              await TutoOciService.updateTelegramAlertSettings(
                phone: rawPhone,
                tgAlertsEnabled: _tgHourlyAlerts || v,
                tgHourlyAlerts: _tgHourlyAlerts,
                tgDailyAlerts: v,
              );
            },
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              ElevatedButton.icon(
                onPressed: () => launchUrl(Uri.parse(connectUrl), mode: LaunchMode.externalApplication),
                icon: const Icon(LucideIcons.send, size: 14),
                label: Text(_tgLinked ? 'Open @Aishleetech_bot' : 'Connect @Aishleetech_bot (₹0)', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold)),
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: const Color(0xFF07111E)),
              ),
              OutlinedButton.icon(
                onPressed: _tgBusy
                    ? null
                    : () async {
                        setState(() => _tgBusy = true);
                        final res = await TutoOciService.updateTelegramAlertSettings(phone: rawPhone, test: true);
                        if (!mounted) return;
                        setState(() => _tgBusy = false);
                        final sent = res?['test']?['sent'] == true;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            backgroundColor: sent ? const Color(0xFF10B981) : const Color(0xFFF59E0B),
                            content: Text(sent ? 'Sent test Telegram reminder for Day $_tgUnlockedDay!' : 'Tap Connect @Aishleetech_bot first to activate ₹0 reminders.'),
                          ),
                        );
                      },
                icon: const Icon(LucideIcons.bell, size: 14),
                label: const Text('Test Alert', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold)),
                style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFF38BDF8), side: const BorderSide(color: Color(0xFF38BDF8))),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildPinSecurityCard(String rawPhone) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: const Color(0xFF0D1526),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: const Color(0xFFFBBF24).withValues(alpha: 0.32)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(LucideIcons.lock, color: Color(0xFFFBBF24), size: 18),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'APP PIN LOCK & SECURITY',
                  style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800, letterSpacing: 0.4),
                ),
              ),
              TextButton(
                onPressed: _hasPin
                    ? () {
                        SessionLock.lockNow();
                        context.go('/lock');
                      }
                    : () => context.push('/onboarding/set-pin'),
                child: Text(
                  _hasPin ? 'Lock Now' : 'Set PIN',
                  style: const TextStyle(color: Color(0xFF34D399), fontSize: 11.5, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _pinLockEnabled,
            activeThumbColor: const Color(0xFF10B981),
            title: const Text('Require 4-Digit App PIN on open', style: TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w700)),
            subtitle: Text(
              _pinLockEnabled ? 'App PIN Lock is ON' : 'App PIN Lock is OFF',
              style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
            ),
            onChanged: (v) async {
              setState(() => _pinLockEnabled = v);
              try {
                await ref.read(authControllerProvider.notifier).togglePinLock(phone: rawPhone, enabled: v);
              } catch (_) {}
            },
          ),
          const Divider(color: Color(0xFF1E293B)),
          const SizedBox(height: 6),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: _pinOtpBusy
                  ? null
                  : () async {
                      setState(() => _pinOtpBusy = true);
                      try {
                        final res = await ref.read(authControllerProvider.notifier).requestPinEditOtp(rawPhone);
                        if (mounted) {
                          setState(() {
                            _pinOtpRequested = true;
                            _pinSecurityUnlocked = false;
                            _pinWaDeepLink = res['wa_deep_link']?.toString();
                            _pinOtpBusy = false;
                          });
                        }
                      } catch (e) {
                        if (mounted) {
                          setState(() => _pinOtpBusy = false);
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(backgroundColor: Colors.redAccent, content: Text('$e')));
                        }
                      }
                    },
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFF38BDF8),
                side: BorderSide(color: const Color(0xFF38BDF8).withValues(alpha: 0.45)),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              icon: const Icon(LucideIcons.messageCircle, size: 15),
              label: const Text('Send WhatsApp OTP to View / Edit App PIN', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
            ),
          ),
          if (_pinOtpRequested && !_pinSecurityUnlocked) ...[
            const SizedBox(height: 12),
            TextField(
              controller: _pinOtpController,
              keyboardType: TextInputType.number,
              maxLength: 6,
              style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold, letterSpacing: 4),
              decoration: InputDecoration(
                counterText: '',
                hintText: '6-digit WhatsApp OTP',
                hintStyle: const TextStyle(color: Color(0xFF475569), fontSize: 12),
                filled: true,
                fillColor: const Color(0xFF111C35),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: ElevatedButton(
                    onPressed: _pinOtpBusy
                        ? null
                        : () async {
                            setState(() => _pinOtpBusy = true);
                            try {
                              final out = await ref.read(authControllerProvider.notifier).verifyPinEditOtp(
                                phone: rawPhone,
                                otp: _pinOtpController.text,
                              );
                              if (mounted) {
                                setState(() {
                                  _pinSecurityTicket = out['security_ticket']?.toString();
                                  _pinSecurityUnlocked = true;
                                  _hasPin = out['has_pin'] == true;
                                  _pinOtpBusy = false;
                                });
                              }
                            } catch (e) {
                              if (mounted) {
                                setState(() => _pinOtpBusy = false);
                                ScaffoldMessenger.of(context).showSnackBar(SnackBar(backgroundColor: Colors.redAccent, content: Text('$e')));
                              }
                            }
                          },
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                    child: const Text('Verify OTP & View Options', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                  ),
                ),
                if (_pinWaDeepLink != null) ...[
                  const SizedBox(width: 8),
                  IconButton(
                    tooltip: 'Open WhatsApp',
                    icon: const Icon(LucideIcons.externalLink, color: Color(0xFF34D399)),
                    onPressed: () => launchUrl(Uri.parse(_pinWaDeepLink!), mode: LaunchMode.externalApplication),
                  ),
                ],
              ],
            ),
          ],
          if (_pinSecurityUnlocked && _pinSecurityTicket != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFF064E3B).withValues(alpha: 0.4),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                'WhatsApp Verified · Username: @${_usernameState.isNotEmpty ? _usernameState : rawPhone} · PIN ${_hasPin ? 'Configured' : 'Not Set'}',
                style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5, fontWeight: FontWeight.w700),
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _newPinController,
                    keyboardType: TextInputType.number,
                    maxLength: 4,
                    obscureText: true,
                    style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                    decoration: InputDecoration(
                      counterText: '',
                      hintText: 'New PIN',
                      hintStyle: const TextStyle(color: Color(0xFF475569), fontSize: 12),
                      filled: true,
                      fillColor: const Color(0xFF111C35),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextField(
                    controller: _confirmPinController,
                    keyboardType: TextInputType.number,
                    maxLength: 4,
                    obscureText: true,
                    style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                    decoration: InputDecoration(
                      counterText: '',
                      hintText: 'Confirm',
                      hintStyle: const TextStyle(color: Color(0xFF475569), fontSize: 12),
                      filled: true,
                      fillColor: const Color(0xFF111C35),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: () async {
                  if (_newPinController.text.length != 4 || _newPinController.text != _confirmPinController.text) {
                    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(backgroundColor: Colors.redAccent, content: Text('Enter matching 4-digit PINs')));
                    return;
                  }
                  try {
                    await ref.read(authControllerProvider.notifier).updatePinWithOtpTicket(
                      phone: rawPhone,
                      ticket: _pinSecurityTicket!,
                      newPin: _newPinController.text,
                      confirmPin: _confirmPinController.text,
                      pinLockEnabled: _pinLockEnabled,
                    );
                    _newPinController.clear();
                    _confirmPinController.clear();
                    _pinOtpController.clear();
                    if (mounted) {
                      setState(() {
                        _pinSecurityUnlocked = false;
                        _pinOtpRequested = false;
                        _hasPin = true;
                      });
                      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(backgroundColor: Color(0xFF10B981), content: Text('App PIN updated via WhatsApp OTP!')));
                    }
                  } catch (e) {
                    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(backgroundColor: Colors.redAccent, content: Text('$e')));
                  }
                },
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                child: const Text('Save New App PIN', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

extension StringSlice on String {
  String sliceLast10() {
    if (length <= 10) return this;
    return substring(length - 10);
  }
}
