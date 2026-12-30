import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'env.dart';
import 'role_config.dart';
import '../features/auth/providers/auth_provider.dart';

class ModeSwitchHelper {
  static String get _apiBase => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  static String mapCategoryToCanonicalRole(String categoryKey) {
    final k = categoryKey.trim().toLowerCase();
    if (k.contains('admin')) return 'admin';
    if (k.contains('parent') || k.contains('family')) return 'parent';
    if (k.contains('teach') || k.contains('educator') || k.contains('coach')) return 'educator';
    if (k.contains('counselor') || k.contains('admission')) return 'counselor';
    return 'student';
  }

  static Future<Map<String, dynamic>?> switchMode(
    BuildContext context,
    WidgetRef ref, {
    required String phone,
    required String targetRoleId,
    String? categoryHint,
    bool forceEditSpecialInputs = false,
  }) async {
    final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
    final clean10 = cleanPhone.length >= 10 ? cleanPhone.substring(cleanPhone.length - 10) : cleanPhone;

    if (clean10.length < 10) {
      await _persistLocalRole(ref, targetRoleId, categoryHint: categoryHint);
      return {'switched': true, 'role_id': targetRoleId};
    }

    try {
      Map<String, dynamic> payload;
      if (forceEditSpecialInputs) {
        final res = await http
            .get(Uri.parse('$_apiBase/api/auth/mode/status?phone=$clean10&role_id=${Uri.encodeComponent(targetRoleId)}'))
            .timeout(const Duration(seconds: 7));
        payload = jsonDecode(res.body) as Map<String, dynamic>;
        payload['switched'] = false;
        payload['needs_special_input'] = true;
      } else {
        final res = await http
            .post(
              Uri.parse('$_apiBase/api/auth/mode/switch'),
              headers: {'Content-Type': 'application/json'},
              body: jsonEncode({
                'phone': clean10,
                'role_id': targetRoleId,
                'hub_category': ?categoryHint,
                'check_special_inputs': true,
              }),
            )
            .timeout(const Duration(seconds: 7));
        payload = jsonDecode(res.body) as Map<String, dynamic>;
      }

      if (payload['switched'] == true && !forceEditSpecialInputs) {
        await _persistLocalRole(
          ref,
          (payload['effective_role_id'] ?? payload['role_id'] ?? targetRoleId).toString(),
          categoryHint: categoryHint ?? payload['main_category']?.toString(),
        );
        return payload;
      }

      if (!context.mounted) return null;
      final saved = await _showSpecialInputsSheet(
        context,
        ref,
        phone: clean10,
        targetRoleId: targetRoleId,
        categoryHint: categoryHint,
        ctxData: payload,
      );
      return saved;
    } catch (_) {
      // Offline / network fallback: still switch cleanly using local prefs without onboarding
      await _persistLocalRole(ref, targetRoleId, categoryHint: categoryHint);
      return {'switched': true, 'role_id': targetRoleId};
    }
  }

  static Future<void> _persistLocalRole(
    WidgetRef ref,
    String roleId, {
    String? categoryHint,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    final mode = RoleConfig.fromString(roleId);
    final exp = RoleConfig.getExperience(mode);
    await prefs.setString('supro_role_id', exp.roleId);
    await prefs.setString('selected_module', exp.heroRoute);
    final nextCat = categoryHint ??
        switch (mode) {
          SuproRoleMode.parent => 'Parent',
          SuproRoleMode.educator => 'Teacher',
          SuproRoleMode.counselor => 'Counselor',
          SuproRoleMode.admin => 'Admin',
          SuproRoleMode.student => 'Student',
        };
    await ref.read(ociAuthStateProvider.notifier).updateCategory(nextCat);
  }

  static Future<Map<String, dynamic>?> _showSpecialInputsSheet(
    BuildContext context,
    WidgetRef ref, {
    required String phone,
    required String targetRoleId,
    String? categoryHint,
    required Map<String, dynamic> ctxData,
  }) async {
    final roleCfg = (ctxData['role_cfg'] as Map?)?.cast<String, dynamic>() ?? {};
    final fields = (ctxData['special_fields'] as Map?)?.cast<String, dynamic>() ?? {};
    final existing = (ctxData['existing_mode_values'] as Map?)?.cast<String, dynamic>() ?? {};
    final prof = (ctxData['profile_summary'] as Map?)?.cast<String, dynamic>() ?? {};

    final chipGroups = ((fields['chip_groups'] as List?) ?? []).cast<Map>();
    final dropdown = (fields['dropdown'] as Map?)?.cast<String, dynamic>();
    final extraInput = (fields['extra_input'] as Map?)?.cast<String, dynamic>();
    final upiInput = (fields['upi_input'] as Map?)?.cast<String, dynamic>();

    final Map<String, String> values = {};
    existing.forEach((k, v) {
      if (v != null && v.toString().trim().isNotEmpty) values[k] = v.toString();
    });
    for (final grp in chipGroups) {
      final k = grp['key']?.toString() ?? '';
      final opts = ((grp['options'] as List?) ?? []).cast<Map>();
      if (k.isNotEmpty && !values.containsKey(k) && opts.isNotEmpty) {
        values[k] = opts.first['id'].toString();
      }
    }
    if (dropdown != null) {
      final dk = dropdown['key']?.toString() ?? '';
      final dOpts = ((dropdown['options'] as List?) ?? []).cast<Map>();
      if (dk.isNotEmpty && !values.containsKey(dk) && dOpts.isNotEmpty) {
        values[dk] = dOpts.first['id'].toString();
      }
    }

    final extraCtrl = TextEditingController(
      text: extraInput != null ? (values[extraInput['key']?.toString() ?? ''] ?? '') : '',
    );
    final upiCtrl = TextEditingController(
      text: upiInput != null ? (values['upi_id'] ?? '') : '',
    );

    final profName = (prof['full_name'] ?? 'Member').toString();
    final profPin = (prof['pincode'] ?? '').toString();
    final profDist = (prof['district'] ?? '').toString();

    final result = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF0D1526),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (sheetCtx) {
        bool saving = false;
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return Padding(
              padding: EdgeInsets.fromLTRB(
                20,
                16,
                20,
                MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 40,
                        height: 4,
                        decoration: BoxDecoration(
                          color: const Color(0xFF334155),
                          borderRadius: BorderRadius.circular(2),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                (roleCfg['title_en'] ?? 'Mode Setup').toString(),
                                style: const TextStyle(color: Colors.white, fontSize: 16.5, fontWeight: FontWeight.w900),
                              ),
                              const SizedBox(height: 3),
                              const Text(
                                'Your profile & PIN are already saved — enter only mode-specific details.',
                                style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          icon: const Icon(LucideIcons.x, color: Color(0xFF94A3B8), size: 18),
                          onPressed: () => Navigator.pop(ctx),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                      decoration: BoxDecoration(
                        color: const Color(0xFF10B981).withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.3)),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Profile: $profName · @$phone${profPin.isNotEmpty ? ' · $profDist ($profPin)' : ''}',
                              style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5, fontWeight: FontWeight.w700),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          GestureDetector(
                            onTap: () {
                              Navigator.pop(ctx);
                              context.push('/profile');
                            },
                            child: const Text(
                              'Edit Profile',
                              style: TextStyle(color: Color(0xFF38BDF8), fontSize: 11.5, fontWeight: FontWeight.w800),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 14),
                    ...chipGroups.map((grp) {
                      final gk = grp['key'].toString();
                      final glabel = (grp['label_en'] ?? gk).toString();
                      final opts = ((grp['options'] as List?) ?? []).cast<Map>();
                      final cur = values[gk];
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              glabel.toUpperCase(),
                              style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 7),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: opts.map((opt) {
                                final oid = opt['id'].toString();
                                final active = cur == oid;
                                return ChoiceChip(
                                  label: Text(
                                    opt['label_en'].toString(),
                                    style: TextStyle(
                                      color: active ? const Color(0xFF060A14) : Colors.white,
                                      fontWeight: FontWeight.w700,
                                      fontSize: 12,
                                    ),
                                  ),
                                  selected: active,
                                  selectedColor: const Color(0xFF10B981),
                                  backgroundColor: const Color(0xFF0F172A),
                                  side: BorderSide(color: active ? const Color(0xFF10B981) : const Color(0xFF1E293B)),
                                  onSelected: (_) => setSheetState(() => values[gk] = oid),
                                );
                              }).toList(),
                            ),
                          ],
                        ),
                      );
                    }),
                    if (dropdown != null) ...[
                      Text(
                        (dropdown['label_en'] ?? '').toString().toUpperCase(),
                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0F172A),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFF1E293B)),
                        ),
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<String>(
                            value: values[dropdown['key'].toString()],
                            dropdownColor: const Color(0xFF111C35),
                            isExpanded: true,
                            style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w600),
                            items: ((dropdown['options'] as List?) ?? []).map((o) {
                              return DropdownMenuItem<String>(
                                value: o['id'].toString(),
                                child: Text(o['label'].toString()),
                              );
                            }).toList(),
                            onChanged: (v) {
                              if (v != null) {
                                setSheetState(() => values[dropdown['key'].toString()] = v);
                              }
                            },
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),
                    ],
                    if (extraInput != null) ...[
                      Text(
                        (extraInput['label_en'] ?? '').toString().toUpperCase(),
                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 6),
                      TextField(
                        controller: extraCtrl,
                        style: const TextStyle(color: Colors.white, fontSize: 13.5),
                        decoration: InputDecoration(
                          hintText: extraInput['placeholder']?.toString() ?? '',
                          hintStyle: const TextStyle(color: Color(0xFF475569)),
                          filled: true,
                          fillColor: const Color(0xFF0F172A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                        ),
                      ),
                      const SizedBox(height: 14),
                    ],
                    if (upiInput != null) ...[
                      Text(
                        (upiInput['label_en'] ?? '').toString().toUpperCase(),
                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 6),
                      TextField(
                        controller: upiCtrl,
                        style: const TextStyle(color: Colors.white, fontSize: 13.5),
                        decoration: InputDecoration(
                          hintText: upiInput['placeholder']?.toString() ?? '',
                          hintStyle: const TextStyle(color: Color(0xFF475569)),
                          filled: true,
                          fillColor: const Color(0xFF0F172A),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
                        ),
                      ),
                      const SizedBox(height: 14),
                    ],
                    const SizedBox(height: 4),
                    SizedBox(
                      height: 48,
                      child: ElevatedButton(
                        onPressed: saving
                            ? null
                            : () async {
                                setSheetState(() => saving = true);
                                try {
                                  if (extraInput != null && extraCtrl.text.trim().isNotEmpty) {
                                    values[extraInput['key'].toString()] = extraCtrl.text.trim();
                                  }
                                  if (upiInput != null && upiCtrl.text.trim().isNotEmpty) {
                                    values['upi_id'] = upiCtrl.text.trim();
                                  }
                                  final res = await http
                                      .post(
                                        Uri.parse('$_apiBase/api/auth/mode/switch'),
                                        headers: {'Content-Type': 'application/json'},
                                        body: jsonEncode({
                                          'phone': phone,
                                          'role_id': targetRoleId,
                                          'hub_category': ?categoryHint,
                                          'mode_inputs': values,
                                          'check_special_inputs': false,
                                        }),
                                      )
                                      .timeout(const Duration(seconds: 8));
                                  final parsed = jsonDecode(res.body) as Map<String, dynamic>;
                                  await _persistLocalRole(
                                    ref,
                                    (parsed['effective_role_id'] ?? targetRoleId).toString(),
                                    categoryHint: categoryHint ?? parsed['main_category']?.toString(),
                                  );
                                  if (ctx.mounted) Navigator.pop(ctx, parsed);
                                } catch (_) {
                                  await _persistLocalRole(ref, targetRoleId, categoryHint: categoryHint);
                                  if (ctx.mounted) Navigator.pop(ctx, {'switched': true, 'role_id': targetRoleId});
                                }
                              },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF10B981),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        child: saving
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              )
                            : const Text('Save Mode Details & Switch →', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5)),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );

    extraCtrl.dispose();
    upiCtrl.dispose();
    return result;
  }
}
