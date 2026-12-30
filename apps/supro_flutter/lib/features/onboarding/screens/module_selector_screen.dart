import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:http/http.dart' as http;
import 'dart:convert';
import '../../../core/aisology_3d_brand.dart';
import '../../../core/env.dart';

class ModuleSelectorScreen extends StatefulWidget {
  const ModuleSelectorScreen({super.key});

  @override
  State<ModuleSelectorScreen> createState() => _ModuleSelectorScreenState();
}

class _ModuleSelectorScreenState extends State<ModuleSelectorScreen> {
  String? _selectedModule;
  bool _isLoading = false;

  final List<Map<String, dynamic>> _modules = [
    {'name': 'TutO Study (300×8)', 'path': '/teacho', 'icon': LucideIcons.graduationCap},
    {'name': 'TestO Mock Exams', 'path': '/testo', 'icon': LucideIcons.clipboardCheck},
    {'name': 'Admissions & Cutoffs', 'path': '/admissions', 'icon': LucideIcons.compass},
    {'name': 'SIA AI Tutor', 'path': '/sia', 'icon': LucideIcons.sparkles},
    {'name': 'Study Analytics', 'path': '/edu/analytics', 'icon': LucideIcons.trendingUp},
    {'name': 'Mains Writing Eval', 'path': '/edu/mains', 'icon': LucideIcons.fileText},
  ];

  Future<void> _completeOnboarding() async {
    if (_selectedModule == null) return;
    setState(() => _isLoading = true);

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('selected_module', _selectedModule!);
      await prefs.setBool('onboarding_complete', true);

      final phone = prefs.getString('user_phone');
      if (phone != null && phone.isNotEmpty) {
        await http.post(
          Uri.parse('${AppEnv.apiUrl}/api/profile/update'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'phone': phone,
            'default_module': _selectedModule,
            'selected_module': _selectedModule,
            'onboarding_complete': true,
          }),
        ).timeout(const Duration(seconds: 4)).catchError((_) => http.Response('', 500));
      }

      if (mounted) {
        context.go(_selectedModule!);
      }
    } catch (_) {
      if (mounted) {
        context.go(_selectedModule ?? '/home');
      }
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      bottomNavigationBar: const AisologyBrandFooter(),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Choose Your Focus (Ages 3–25)',
                style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold, color: Colors.white),
              ),
              const SizedBox(height: 8),
              const Text(
                'Pick where you want to start. You can switch anytime from Study Home.',
                style: TextStyle(fontSize: 14, color: Color(0xFF94A3B8)),
              ),
              const SizedBox(height: 20),
              Expanded(
                child: GridView.builder(
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    mainAxisSpacing: 12,
                    crossAxisSpacing: 12,
                    childAspectRatio: 1.25,
                  ),
                  itemCount: _modules.length,
                  itemBuilder: (ctx, i) {
                    final m = _modules[i];
                    final selected = _selectedModule == m['path'];
                    return InkWell(
                      onTap: () => setState(() => _selectedModule = m['path'] as String),
                      borderRadius: BorderRadius.circular(16),
                      child: Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: selected ? const Color(0xFF10B981).withValues(alpha: 0.16) : const Color(0xFF0F172A),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: selected ? const Color(0xFF10B981) : const Color(0xFF1E293B),
                            width: selected ? 1.6 : 1,
                          ),
                        ),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              m['icon'] as IconData,
                              size: 28,
                              color: selected ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                            ),
                            const SizedBox(height: 10),
                            Text(
                              m['name'] as String,
                              textAlign: TextAlign.center,
                              style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.bold),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: _selectedModule == null || _isLoading ? null : _completeOnboarding,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 15),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: _isLoading
                      ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('Start Learning →', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
