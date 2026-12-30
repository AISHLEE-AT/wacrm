import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../core/api_client.dart';

class AdminScreen extends StatefulWidget {
  const AdminScreen({super.key});

  @override
  State<AdminScreen> createState() => _AdminScreenState();
}

class _AdminScreenState extends State<AdminScreen> {
  bool _isLoading = true;
  List<dynamic> _submissions = [];
  int _courseCount = 0;

  @override
  void initState() {
    super.initState();
    _fetchEduAdminData();
  }

  Future<void> _fetchEduAdminData() async {
    setState(() => _isLoading = true);
    try {
      final results = await Future.wait([
        ApiClient.getJson('/api/tuto/submissions/list', cacheKey: 'admin_sub_v1', ttlSeconds: 60).catchError((_) => <String, dynamic>{}),
        ApiClient.getJson('/api/tuto/courses', cacheKey: 'admin_courses_v1', ttlSeconds: 300).catchError((_) => <String, dynamic>{}),
      ]);
      final subMap = results[0] is Map ? results[0] as Map<String, dynamic> : <String, dynamic>{};
      final courseMap = results[1] is Map ? results[1] as Map<String, dynamic> : <String, dynamic>{};
      final courses = (courseMap['courses'] ?? courseMap['data'] ?? <dynamic>[]) as List<dynamic>;
      if (mounted) {
        setState(() {
          _submissions = (subMap['submissions'] ?? <dynamic>[]) as List<dynamic>;
          _courseCount = courses.length;
          _isLoading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0A0F1E),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => context.canPop() ? context.pop() : context.go('/home'),
        ),
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'AISOLOGY Admin Studio',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16.5, color: Colors.white),
            ),
            Text(
              'The Study of Super-Intelligence · aisology.win',
              style: TextStyle(fontSize: 10.5, color: Color(0xFF34D399)),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _fetchEduAdminData,
            icon: const Icon(LucideIcons.refreshCw, color: Color(0xFF94A3B8), size: 20),
          ),
        ],
      ),
      body: _isLoading
          ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(
                      colors: [Color(0xFF064E3B), Color(0xFF0F172A)],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.35)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Education & Admissions Management',
                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Courses synced: $_courseCount • Recent learner submissions: ${_submissions.length}',
                        style: const TextStyle(color: Color(0xFFA7F3D0), fontSize: 12),
                      ),
                      const SizedBox(height: 14),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          ElevatedButton.icon(
                            onPressed: () => context.push('/tuto_admin'),
                            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                            icon: const Icon(LucideIcons.graduationCap, size: 15),
                            label: const Text('TutO Content Studio', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                          ),
                          OutlinedButton.icon(
                            onPressed: () => context.push('/edu/analytics'),
                            style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFF38BDF8), side: const BorderSide(color: Color(0xFF38BDF8))),
                            icon: const Icon(LucideIcons.trendingUp, size: 15),
                            label: const Text('Learner Analytics', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                          ),
                          OutlinedButton.icon(
                            onPressed: () => context.push('/admissions'),
                            style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFFA78BFA), side: const BorderSide(color: Color(0xFFA78BFA))),
                            icon: const Icon(LucideIcons.compass, size: 15),
                            label: const Text('Admissions Desk', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 18),
                const Text(
                  'Recent Student Task Submissions',
                  style: TextStyle(color: Color(0xFF94A3B8), fontWeight: FontWeight.bold, fontSize: 12),
                ),
                const SizedBox(height: 10),
                if (_submissions.isEmpty)
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0F172A),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFF1E293B)),
                    ),
                    child: const Text(
                      'No pending submissions found. Open TutO Studio to inspect full curriculum & submissions.',
                      style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                    ),
                  )
                else
                  ..._submissions.take(25).map((sub) => Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0F172A),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: const Color(0xFF1E293B)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (sub['student_name'] ?? sub['phone'] ?? 'Learner').toString(),
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${sub['course_id'] ?? ''} • Day ${sub['day_number'] ?? '-'} • Status: ${sub['status'] ?? 'submitted'}',
                              style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
                            ),
                          ],
                        ),
                      )),
              ],
            ),
    );
  }
}
