import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/api_client.dart';
import '../../../core/env.dart';

class JobAlertItem {
  final String id;
  final String title;
  final String org;
  final String location;
  final String type;
  final Color badgeColor;
  final String vacancies;
  final String deadline;
  final String qualification;
  final String url;

  const JobAlertItem({
    required this.id,
    required this.title,
    required this.org,
    required this.location,
    required this.type,
    required this.badgeColor,
    required this.vacancies,
    required this.deadline,
    required this.qualification,
    required this.url,
  });

  factory JobAlertItem.fromJson(Map<String, dynamic> j) {
    final hex = (j['badge_color'] ?? '#10B981').toString().replaceFirst('#', '');
    final parsedColor = int.tryParse('FF$hex', radix: 16);
    return JobAlertItem(
      id: (j['id'] ?? '').toString(),
      title: (j['title'] ?? '').toString(),
      org: (j['org'] ?? '').toString(),
      location: (j['location'] ?? '').toString(),
      type: (j['category'] ?? j['type'] ?? 'TN Govt').toString(),
      badgeColor: parsedColor != null ? Color(parsedColor) : const Color(0xFF10B981),
      vacancies: (j['vacancies'] ?? '').toString(),
      deadline: (j['deadline'] ?? '').toString(),
      qualification: (j['qualification'] ?? '').toString(),
      url: (j['apply_url'] ?? j['url'] ?? 'https://www.tnpsc.gov.in').toString(),
    );
  }
}

class CareerHubScreen extends ConsumerStatefulWidget {
  const CareerHubScreen({super.key});

  @override
  ConsumerState<CareerHubScreen> createState() => _CareerHubScreenState();
}

class _CareerHubScreenState extends ConsumerState<CareerHubScreen> {
  String _selectedCategory = 'ALL';
  String _searchQuery = '';
  bool _isLoading = true;
  List<JobAlertItem> _jobAlerts = [];

  @override
  void initState() {
    super.initState();
    _fetchJobs();
  }

  Future<void> _fetchJobs() async {
    if (mounted) setState(() => _isLoading = true);
    try {
      final data = await ApiClient.getJson(
        '/api/career/jobs',
        cacheKey: 'career_jobs_v1',
        ttlSeconds: 3600,
      );
      final raw = (data is Map ? data['jobs'] : null) as List<dynamic>? ?? [];
      if (mounted) {
        setState(() {
          _jobAlerts = raw
              .whereType<Map<String, dynamic>>()
              .map(JobAlertItem.fromJson)
              .toList();
          _isLoading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  void _openUrl(String url) async {
    final uri = Uri.parse(url);
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _consultCareerMentor(String jobTitle) async {
    final text = 'வணக்கம் SuprO Career AI! எனக்கு "$jobTitle" தேர்வுக்கான தயாரிப்பு திட்டம், பாடத்திட்டம் மற்றும் மாதிரித் தேர்வு வழிகாட்டுதல் தேவை.';
    final clean = AppEnv.wabaPhone.replaceAll(RegExp(r'\D'), '');
    final uri = Uri.parse('https://wa.me/$clean?text=${Uri.encodeComponent(text)}');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _jobAlerts.where((j) {
      final matchesCat = _selectedCategory == 'ALL' || (j.type == _selectedCategory);
      final q = _searchQuery.toLowerCase();
      final matchesSearch = q.isEmpty ||
          j.title.toLowerCase().contains(q) ||
          j.org.toLowerCase().contains(q) ||
          j.qualification.toLowerCase().contains(q);
      return matchesCat && matchesSearch;
    }).toList();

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
              'AISOLOGY Admissions & Career',
              style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.bold, color: Colors.white),
            ),
            Text(
              'The Study of Super-Intelligence · TNEA, NEET & Cutoffs',
              style: TextStyle(fontSize: 10.5, color: Color(0xFF34D399)),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _fetchJobs,
            icon: const Icon(LucideIcons.refreshCw, color: Color(0xFF94A3B8), size: 18),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _fetchJobs,
        color: const Color(0xFF10B981),
        child: CustomScrollView(
          slivers: [
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                child: Column(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        gradient: const LinearGradient(
                          colors: [Color(0xFF064E3B), Color(0xFF065F46), Color(0xFF047857)],
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                        ),
                        borderRadius: BorderRadius.circular(16),
                      ),
                      child: Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: Colors.white.withValues(alpha: 0.15),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Icon(LucideIcons.briefcase, color: Colors.white, size: 28),
                          ),
                          const SizedBox(width: 14),
                          const Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'AISOLOGY Admissions & Youth Alerts',
                                  style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.bold),
                                ),
                                SizedBox(height: 4),
                                Text(
                                  'College cutoffs, entrance notifications, scholarships & TutO exam preparation.',
                                  style: TextStyle(color: Color(0xFFA7F3D0), fontSize: 11, height: 1.3),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    Container(
                      decoration: BoxDecoration(
                        color: const Color(0xFF1E293B),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFF334155)),
                      ),
                      child: TextField(
                        onChanged: (val) => setState(() => _searchQuery = val),
                        style: const TextStyle(color: Colors.white),
                        decoration: const InputDecoration(
                          hintText: 'Search jobs, exam, board, qualification...',
                          hintStyle: TextStyle(color: Color(0xFF64748B), fontSize: 13),
                          prefixIcon: Icon(LucideIcons.search, color: Color(0xFF94A3B8), size: 18),
                          border: InputBorder.none,
                          contentPadding: EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          _filterChip('ALL', 'All Vacancies'),
                          _filterChip('TN Govt', 'TNPSC / State'),
                          _filterChip('Central Govt', 'SSC / Railway'),
                          _filterChip('Banking', 'SBI / IBPS'),
                          _filterChip('IT Software', 'Zoho / Tech'),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (_isLoading && _jobAlerts.isEmpty)
              const SliverFillRemaining(
                child: Center(child: CircularProgressIndicator(color: Color(0xFF10B981))),
              )
            else if (filtered.isEmpty)
              const SliverFillRemaining(
                child: Center(
                  child: Text('No matching job alerts found.', style: TextStyle(color: Color(0xFF94A3B8))),
                ),
              )
            else
              SliverPadding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                sliver: SliverList(
                  delegate: SliverChildBuilderDelegate(
                    (context, index) {
                      final job = filtered[index];
                      return Container(
                        margin: const EdgeInsets.only(bottom: 14),
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: const Color(0xFF1E293B),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: const Color(0xFF334155)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: job.badgeColor.withValues(alpha: 0.15),
                                    borderRadius: BorderRadius.circular(6),
                                    border: Border.all(color: job.badgeColor.withValues(alpha: 0.4)),
                                  ),
                                  child: Text(
                                    job.type,
                                    style: TextStyle(color: job.badgeColor, fontSize: 10, fontWeight: FontWeight.bold),
                                  ),
                                ),
                                const Spacer(),
                                const Icon(LucideIcons.calendar, color: Color(0xFF94A3B8), size: 13),
                                const SizedBox(width: 4),
                                Text(job.deadline, style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(job.title, style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.bold)),
                            const SizedBox(height: 2),
                            Text('${job.org} • ${job.location}', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 12)),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                const Icon(LucideIcons.award, color: Color(0xFFF59E0B), size: 14),
                                const SizedBox(width: 4),
                                Text('Vacancies: ${job.vacancies}', style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12, fontWeight: FontWeight.w600)),
                                const Spacer(),
                                const Icon(LucideIcons.graduationCap, color: Color(0xFFA78BFA), size: 14),
                                const SizedBox(width: 4),
                                Flexible(
                                  child: Text(job.qualification, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 11)),
                                ),
                              ],
                            ),
                            const SizedBox(height: 14),
                            Row(
                              children: [
                                Expanded(
                                  child: ElevatedButton.icon(
                                    onPressed: () => _openUrl(job.url),
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: const Color(0xFF10B981),
                                      foregroundColor: Colors.white,
                                      padding: const EdgeInsets.symmetric(vertical: 10),
                                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                    ),
                                    icon: const Icon(LucideIcons.externalLink, size: 14),
                                    label: const Text('Official Notification', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                IconButton(
                                  onPressed: () => _consultCareerMentor(job.title),
                                  style: IconButton.styleFrom(
                                    backgroundColor: const Color(0xFF8B5CF6).withValues(alpha: 0.15),
                                    foregroundColor: const Color(0xFFA78BFA),
                                    padding: const EdgeInsets.all(10),
                                  ),
                                  icon: const Icon(LucideIcons.sparkles, size: 18),
                                  tooltip: 'AI Exam Mentor & Syllabus',
                                ),
                              ],
                            ),
                          ],
                        ),
                      );
                    },
                    childCount: filtered.length,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _filterChip(String id, String label) {
    final isSelected = _selectedCategory == id;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: FilterChip(
        label: Text(label),
        labelStyle: TextStyle(
          color: isSelected ? Colors.white : const Color(0xFF94A3B8),
          fontSize: 12,
          fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
        ),
        selected: isSelected,
        selectedColor: const Color(0xFF10B981),
        backgroundColor: const Color(0xFF1E293B),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: isSelected ? const Color(0xFF10B981) : const Color(0xFF334155)),
        ),
        onSelected: (_) => setState(() => _selectedCategory = id),
      ),
    );
  }
}
