import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/env.dart';
import '../../../core/offline_cache_service.dart';

class TutoOciService {
  static const String baseUrl = AppEnv.apiUrl;

  /// 1. Sync Student Profile to OCI Postgres (Zero Supabase)
  static Future<bool> syncProfile({
    required String phone,
    required String fullName,
    required String academicClass,
    required String schoolBoard,
    required String futuristicAmbition,
    required String activeCourseId,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/profile/sync'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': cleanPhone.isNotEmpty ? cleanPhone : 'anonymous',
          'fullName': fullName.trim(),
          'academicClass': academicClass,
          'schoolBoard': schoolBoard,
          'futuristicAmbition': futuristicAmbition,
          'activeCourseId': activeCourseId,
        }),
      );
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        return data['success'] == true;
      }
      return false;
    } catch (e) {
      print('TutoOciService.syncProfile error: $e');
      return false;
    }
  }

  /// 2. Fetch Today's Planner for Student & Day (Offline-Resilient)
  static Future<Map<String, dynamic>?> fetchTodayPlanner({
    required String phone,
    required String courseId,
    required String ambitionId,
    required int dayNumber,
  }) async {
    final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
    final cacheKey = 'tuto_planner_${cleanPhone}_${courseId}_${ambitionId}_$dayNumber';

    try {
      final url = Uri.parse(
        '$baseUrl/api/tuto/planner/today?phone=${Uri.encodeComponent(cleanPhone)}'
        '&courseId=${Uri.encodeComponent(courseId)}'
        '&ambitionId=${Uri.encodeComponent(ambitionId)}'
        '&dayNumber=$dayNumber',
      );
      final res = await http.get(url).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes));
        if (data['success'] == true) {
          await OfflineCacheService.set(cacheKey, data, ttlSeconds: 86400);
          return data;
        }
      }
    } catch (e) {
      print('TutoOciService.fetchTodayPlanner error, falling back to cache: $e');
    }

    // Fallback to local offline cache
    final cached = await OfflineCacheService.get(cacheKey, ignoreExpiration: true);
    if (cached != null && cached is Map<String, dynamic>) {
      return cached;
    }
    return null;
  }

  /// 3. Toggle Class or Yoga Task Completion & Update Progress
  static Future<bool> toggleTask({
    required String phone,
    required String courseId,
    required int dayNumber,
    required String taskType, // 'class' | 'yoga' | 'daily_test'
    int? classIndex,
    required bool completed,
    required int xp,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/planner/task/toggle'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': cleanPhone,
          'courseId': courseId,
          'dayNumber': dayNumber,
          'taskType': taskType,
          if (classIndex != null) 'classIndex': classIndex,
          'completed': completed,
          'xp': xp,
        }),
      );
      return res.statusCode == 200;
    } catch (e) {
      print('TutoOciService.toggleTask error: $e');
      return false;
    }
  }

  /// 4. Submit Student Day Mission (Module 1)
  static Future<bool> submitDayMission({
    required String studentName,
    required String studentPhone,
    required String academicClass,
    required String ambitionId,
    required String courseId,
    required int dayNumber,
    required int classesCompleted,
    int totalClasses = 10,
    required bool yogaCompleted,
    int testScore = 0,
    required int xpEarned,
    String studentNotes = '',
    String homeworkUrl = '',
  }) async {
    try {
      final cleanPhone = studentPhone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/submissions/submit'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'studentName': studentName,
          'studentPhone': cleanPhone.isNotEmpty ? cleanPhone : '9876543210',
          'academicClass': academicClass,
          'ambitionId': ambitionId,
          'courseId': courseId,
          'dayNumber': dayNumber,
          'classesCompleted': classesCompleted,
          'totalClasses': totalClasses,
          'yogaCompleted': yogaCompleted,
          'testScore': testScore,
          'xpEarned': xpEarned,
          'studentNotes': studentNotes.trim(),
          'homeworkUrl': homeworkUrl,
        }),
      );
      return res.statusCode == 200;
    } catch (e) {
      print('TutoOciService.submitDayMission error: $e');
      return false;
    }
  }

  /// 5. Fetch Student In-App Alerts (Module 2 Teacher Reviews - Offline-Resilient)
  static Future<List<Map<String, dynamic>>> fetchStudentAlerts(String phone) async {
    final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
    if (cleanPhone.isEmpty) return [];
    final cacheKey = 'tuto_alerts_$cleanPhone';

    try {
      final res = await http.get(
        Uri.parse('$baseUrl/api/tuto/student/alerts?phone=${Uri.encodeComponent(cleanPhone)}'),
      ).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes));
        if (data['success'] == true && data['alerts'] is List) {
          final alerts = List<Map<String, dynamic>>.from(data['alerts']);
          await OfflineCacheService.set(cacheKey, alerts, ttlSeconds: 3600);
          return alerts;
        }
      }
    } catch (e) {
      print('TutoOciService.fetchStudentAlerts error, checking cache: $e');
    }

    final cached = await OfflineCacheService.get(cacheKey, ignoreExpiration: true);
    if (cached != null && cached is List) {
      return List<Map<String, dynamic>>.from(cached);
    }
    return [];
  }

  /// 6. Dismiss Alert and Claim Bonus XP
  static Future<bool> dismissAlert(dynamic alertId) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/student/alerts/dismiss'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'alertId': alertId}),
      );
      return res.statusCode == 200;
    } catch (e) {
      print('TutoOciService.dismissAlert error: $e');
      return false;
    }
  }

  /// 7. Admin: Get Day Plan from OCI Cloud
  static Future<Map<String, dynamic>?> getAdminDayPlan({
    required String courseId,
    required String ambitionId,
    required int dayNumber,
  }) async {
    try {
      final res = await http.get(
        Uri.parse(
          '$baseUrl/api/tuto/admin/day-plan/get?courseId=${Uri.encodeComponent(courseId)}'
          '&ambitionId=${Uri.encodeComponent(ambitionId)}'
          '&dayNumber=$dayNumber',
        ),
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes));
        if (data['success'] == true) {
          return data;
        }
      }
      return null;
    } catch (e) {
      print('TutoOciService.getAdminDayPlan error: $e');
      return null;
    }
  }

  /// 8. Admin: Save Custom Day Plan to OCI Cloud
  static Future<Map<String, dynamic>> saveAdminDayPlan({
    required String courseId,
    required String courseTitle,
    required int dayNumber,
    required List<dynamic> classes,
    Map<String, dynamic>? yoga,
    Map<String, dynamic>? dailyTest,
    String? topicTitle,
    String? chapterTitle,
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/admin/day-plan/save'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'courseId': courseId,
          'courseTitle': courseTitle,
          'dayNumber': dayNumber,
          'classes': classes,
          'yoga': yoga,
          'dailyTest': dailyTest,
          'topicTitle': topicTitle ?? 'Day $dayNumber Curriculum Plan',
          'chapterTitle': chapterTitle ?? 'Term Progression',
        }),
      );
      final data = jsonDecode(utf8.decode(res.bodyBytes));
      return {
        'success': res.statusCode == 200 && data['success'] == true,
        'error': data['error'],
      };
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  /// 9. Admin: List Student Day Submissions
  static Future<List<Map<String, dynamic>>> listSubmissions() async {
    try {
      final res = await http.get(
        Uri.parse('$baseUrl/api/tuto/submissions/list'),
      ).timeout(const Duration(seconds: 10));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes));
        if (data['success'] == true && data['submissions'] is List) {
          return List<Map<String, dynamic>>.from(data['submissions']);
        }
      }
      return [];
    } catch (e) {
      print('TutoOciService.listSubmissions error: $e');
      return [];
    }
  }

  /// 10. Admin: Review Student Submission & Trigger Alert (Module 2)
  static Future<Map<String, dynamic>> reviewAndAlert({
    required int submissionId,
    required String teacherName,
    required String remarks,
    int rating = 5,
    int bonusXp = 100,
    bool sendWhatsApp = true,
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/submissions/review-and-alert'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'submissionId': submissionId,
          'teacherName': teacherName,
          'remarks': remarks,
          'rating': rating,
          'bonusXp': bonusXp,
          'sendWhatsApp': sendWhatsApp,
        }),
      );
      final data = jsonDecode(utf8.decode(res.bodyBytes));
      return {
        'success': res.statusCode == 200 && data['success'] == true,
        'error': data['error'],
      };
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  /// Education OS v5: Official Tamil Nadu & National Festival Days across 365-Day Year
  static const Map<int, Map<String, String>> festivalDayMap = {
    15: {'name': 'Pongal Harvest & Culture Day', 'name_ta': 'பொங்கல் திருநாள்'},
    26: {'name': 'Republic Day Heritage Special', 'name_ta': 'குடியரசு தினம்'},
    45: {'name': 'National Science & Innovation Day', 'name_ta': 'தேசிய அறிவியல் தினம்'},
    75: {'name': 'Social Justice & Women Leaders Day', 'name_ta': 'சமூக நீதி தினம்'},
    105: {'name': 'Tamil New Year (Puthandu) Special', 'name_ta': 'தமிழ்ப் புத்தாண்டு'},
    135: {'name': 'World Environment & Forest Day', 'name_ta': 'சுற்றுச்சூழல் தினம்'},
    165: {'name': 'National Reading & Library Day', 'name_ta': 'வாசிப்புத் திருநாள்'},
    195: {'name': 'Mid-Year Consolidation Holiday', 'name_ta': 'அரையாண்டு ஓய்வு நாள்'},
    225: {'name': 'Independence Day Freedom Special', 'name_ta': 'சுதந்திர தினம்'},
    245: {'name': 'Teachers Day Mentoring Special', 'name_ta': 'ஆசிரியர் தினம்'},
    275: {'name': 'Gandhi Jayanthi Ethics Special', 'name_ta': 'காந்தி ஜெயந்தி'},
    295: {'name': 'Deepavali Light & Safety Day', 'name_ta': 'தீபாவளித் திருநாள்'},
    325: {'name': 'Constitution Day (Samvidhan Divas)', 'name_ta': 'அரசியலமைப்பு தினம்'},
    345: {'name': 'Christmas & Global Harmony Holiday', 'name_ta': 'கிறிஸ்துமஸ் திருநாள்'},
    365: {'name': '365-Day Graduation & Grand Mastery', 'name_ta': '365-நாள் பட்டமளிப்பு நாள்'},
  };

  static Map<String, dynamic> getDayCalendarMetadata(int dayNumber) {
    final safeDay = dayNumber.clamp(1, 365);
    final fest = festivalDayMap[safeDay];
    if (fest != null) {
      return {
        'dayNumber': safeDay,
        'isHoliday': true,
        'holidayType': 'festival',
        'festivalName': fest['name'],
        'festivalNameTa': fest['name_ta'],
        'requiredHours': 1,
      };
    }
    if (safeDay % 7 == 0) {
      return {
        'dayNumber': safeDay,
        'isHoliday': true,
        'holidayType': 'weekly_review',
        'festivalName': 'Weekly Holiday · Review & Rest',
        'festivalNameTa': 'வார விடுமுறை · மீள்பார்வை',
        'requiredHours': 1,
      };
    }
    return {
      'dayNumber': safeDay,
      'isHoliday': false,
      'holidayType': 'regular',
      'festivalName': null,
      'festivalNameTa': null,
      'requiredHours': 6,
    };
  }

  /// 11. Fetch 365-Day Academic Calendar & Unlocked Day from PostgreSQL
  static Future<Map<String, dynamic>?> fetchYearCalendar({
    required String phone,
    String courseId = 'school-std-10',
    int start = 1,
    int count = 365,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final uri = Uri.parse(
        '$baseUrl/api/edu/year-calendar?phone=${Uri.encodeComponent(cleanPhone)}'
        '&course_id=${Uri.encodeComponent(courseId)}&track=${Uri.encodeComponent(courseId)}&start=$start&count=$count',
      );
      final res = await http.get(uri).timeout(const Duration(seconds: 10));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 12. Mark 365x8 Hourly Slot Done & Auto-Unlock Next Day
  static Future<Map<String, dynamic>?> completeHourlySession({
    required String phone,
    required String courseId,
    required int dayNumber,
    required int sessionNumber,
    String learnerKey = 'primary',
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/360/education/300x8/complete'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': cleanPhone,
          'courseId': courseId,
          'dayNumber': dayNumber,
          'sessionNumber': sessionNumber,
          'scorePct': 95,
          'learnerKey': learnerKey,
        }),
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 13. Explicitly Complete & Unlock Day N+1 (Strict sequential day lock)
  static Future<Map<String, dynamic>?> unlockNextDay({
    required String phone,
    required String courseId,
    required int dayNumber,
    bool forceSkip = false,
    String learnerKey = 'primary',
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/edu/day/unlock-next'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': cleanPhone,
          'course_id': courseId,
          'track': courseId,
          'day_number': dayNumber,
          'force_instructor_skip': forceSkip,
          'learner_key': learnerKey,
        }),
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 13b. Adaptive TutO Template (LKG to After-College Competitive Exams + Family Learners)
  static Future<Map<String, dynamic>?> fetchTutoTemplate({
    String phone = '',
    String track = 'class_10',
    String board = 'TNSB',
    String term = '',
    String learnerKey = 'primary',
    int day = 1,
    int calStart = 1,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final q = <String, String>{
        'phone': cleanPhone,
        'track': track,
        'board': board,
        'learner_key': learnerKey,
        'day': '$day',
        'cal_start': '$calStart',
      };
      if (term.isNotEmpty) q['term'] = term;
      final uri = Uri.parse('$baseUrl/api/edu/tuto/template').replace(queryParameters: q);
      final res = await http.get(uri).timeout(const Duration(seconds: 10));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
        await OfflineCacheService.set('tuto_tpl_${track}_${board}_${learnerKey}_d$day', data, ttlSeconds: 86400);
        return data;
      }
    } catch (_) {}
    final cached = await OfflineCacheService.get('tuto_tpl_${track}_${board}_${learnerKey}_d$day', ignoreExpiration: true);
    if (cached is Map<String, dynamic>) return cached;
    if (cached is Map) return Map<String, dynamic>.from(cached);
    return null;
  }

  /// 13c. Family Multi-Learner Management (LKG child + 10th sibling etc.)
  static Future<List<Map<String, dynamic>>> listFamilyLearners(String phone) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      if (cleanPhone.length < 10) return [];
      final res = await http.get(
        Uri.parse('$baseUrl/api/edu/family-learners?phone=${Uri.encodeComponent(cleanPhone)}'),
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes));
        if (data['learners'] is List) return List<Map<String, dynamic>>.from(data['learners']);
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>?> upsertFamilyLearner({
    required String phone,
    String? learnerKey,
    required String learnerName,
    required String trackKey,
    String schoolBoard = 'TNSB',
    String examTerm = 'auto',
    bool setActive = true,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/edu/family-learners'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': cleanPhone,
          if (learnerKey != null) 'learner_key': learnerKey,
          'learner_name': learnerName,
          'track_key': trackKey,
          'school_board': schoolBoard,
          'exam_term': examTerm,
          'set_active': setActive,
        }),
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  static Future<Map<String, dynamic>?> switchFamilyLearner({
    required String phone,
    required String learnerKey,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/edu/family-learners/switch'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'phone': cleanPhone, 'learner_key': learnerKey}),
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  static Future<bool> deleteFamilyLearner({
    required String phone,
    required String learnerKey,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.delete(
        Uri.parse('$baseUrl/api/edu/family-learners/${Uri.encodeComponent(learnerKey)}?phone=${Uri.encodeComponent(cleanPhone)}'),
      ).timeout(const Duration(seconds: 8));
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  /// 14. Fetch Class-Wise Free Telegram Alert Settings
  static Future<Map<String, dynamic>?> fetchTelegramAlertSettings(String phone) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      if (cleanPhone.isEmpty) return null;
      final res = await http
          .get(Uri.parse('$baseUrl/api/edu/telegram-alerts?phone=${Uri.encodeComponent(cleanPhone)}'))
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 15. Update or Test Class-Wise Free Telegram Alerts
  static Future<Map<String, dynamic>?> updateTelegramAlertSettings({
    required String phone,
    bool? tgAlertsEnabled,
    bool? tgHourlyAlerts,
    bool? tgDailyAlerts,
    bool pauseToday = false,
    bool test = false,
  }) async {
    try {
      final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
      if (cleanPhone.isEmpty) return null;
      final body = <String, dynamic>{
        'phone': cleanPhone,
        if (tgAlertsEnabled != null) 'tg_alerts_enabled': tgAlertsEnabled,
        if (tgHourlyAlerts != null) 'tg_hourly_alerts': tgHourlyAlerts,
        if (tgDailyAlerts != null) 'tg_daily_alerts': tgDailyAlerts,
        if (pauseToday) 'pause_today': true,
        if (test) 'test': true,
      };
      final res = await http
          .post(
            Uri.parse('$baseUrl/api/edu/telegram-alerts'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  /// 16. Admin 365x8 Hourly Plan Studio APIs (YouTube Link, Content Link & Gemini AI Content)
  static Future<Map<String, dynamic>?> getAdminHourlyPlan({
    required String track,
    String board = 'ALL',
    int dayNumber = 1,
    String phone = '',
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/tuto/admin/hourly-plan').replace(queryParameters: {
        'track': track,
        'board': board,
        'day': '$dayNumber',
        if (phone.isNotEmpty) 'phone': phone.replaceAll(RegExp(r'\D'), ''),
      });
      final res = await http.get(uri).timeout(const Duration(seconds: 10));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  static Future<Map<String, dynamic>> saveAdminHourlyPlan({
    required String track,
    String board = 'ALL',
    required int dayNumber,
    required List<Map<String, dynamic>> hourlySlots,
    String updatedBy = 'admin_app',
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/admin/hourly-plan/save'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'track': track,
          'board': board,
          'dayNumber': dayNumber,
          'hourlySlots': hourlySlots,
          'updatedBy': updatedBy,
        }),
      ).timeout(const Duration(seconds: 12));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  static Future<Map<String, dynamic>> generateAdminHourAiContent({
    required String track,
    String board = 'ALL',
    required int dayNumber,
    required int hourNumber,
    String subject = '',
    String mode = '',
    String topicTitle = '',
    String microNote = '',
    String youtubeUrl = '',
    String contentUrl = '',
    String phone = '',
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/tuto/admin/hourly-plan/ai-generate'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'track': track,
          'board': board,
          'dayNumber': dayNumber,
          'hourNumber': hourNumber,
          'subject': subject,
          'mode': mode,
          'topicTitle': topicTitle,
          'microNote': microNote,
          'youtubeUrl': youtubeUrl,
          'contentUrl': contentUrl,
          'phone': phone.replaceAll(RegExp(r'\D'), ''),
        }),
      ).timeout(const Duration(seconds: 30));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  static Future<List<Map<String, dynamic>>> fetchUnifiedCatalog() async {
    try {
      final res = await http
          .get(Uri.parse('$baseUrl/api/testo/courses'))
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
        final raw = data['courses'] ?? data['tracks'] ?? [];
        if (raw is List) {
          return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
        }
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> saveAdminAdhocCourse({
    String trackKey = '',
    required String label,
    String labelTa = '',
    String category = 'Custom / Special',
    String recommendedBoard = 'ALL',
    String description = '',
    String phone = '',
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/testo/admin/course/save'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          if (trackKey.isNotEmpty) 'trackKey': trackKey,
          'label': label,
          if (labelTa.isNotEmpty) 'labelTa': labelTa,
          'category': category,
          'recommendedBoard': recommendedBoard,
          'description': description,
          'phone': phone.replaceAll(RegExp(r'\D'), ''),
        }),
      ).timeout(const Duration(seconds: 12));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  static Future<Map<String, dynamic>> syncTutoTopicsToTesto({
    required String track,
    String board = 'ALL',
    required int dayNumber,
    String phone = '',
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/testo/admin/sync-from-tuto'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'track': track,
          'board': board,
          'dayNumber': dayNumber,
          'phone': phone.replaceAll(RegExp(r'\D'), ''),
        }),
      ).timeout(const Duration(seconds: 12));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  static Future<List<Map<String, dynamic>>> listSeparateTestSeries(String track) async {
    try {
      final uri = Uri.parse('$baseUrl/api/testo/series').replace(queryParameters: {'track': track});
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
        final list = (data['series'] as List?) ?? [];
        return list.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> saveAdminSeparateSeries({
    required String trackKey,
    required String title,
    String seriesType = 'mock_series',
    String description = '',
    bool isStrict = true,
    String phone = '',
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/testo/admin/series/save'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'trackKey': trackKey,
          'title': title,
          'seriesType': seriesType,
          'description': description,
          'strictCbt': isStrict,
          'isPublished': true,
          'phone': phone.replaceAll(RegExp(r'\D'), ''),
        }),
      ).timeout(const Duration(seconds: 12));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  static Future<Map<String, dynamic>> aiGenerateSeriesItem({
    required int seriesId,
    required String trackKey,
    required String testTitle,
    String subject = 'Mixed',
    String sourceText = '',
    int questionCount = 10,
    bool strictCbt = true,
    String phone = '',
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/testo/admin/series/item/ai-generate'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'seriesId': seriesId,
          'trackKey': trackKey,
          'testTitle': testTitle,
          'subject': subject,
          'sourceText': sourceText,
          'questionCount': questionCount,
          'strictCbt': strictCbt,
          'phone': phone.replaceAll(RegExp(r'\D'), ''),
        }),
      ).timeout(const Duration(seconds: 35));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  static Future<List<Map<String, dynamic>>> listCourseResources(String track) async {
    try {
      final uri = Uri.parse('$baseUrl/api/testo/resources').replace(queryParameters: {'track': track});
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final data = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
        final list = (data['resources'] as List?) ?? [];
        return list.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> generateAdminMediaAiContent({
    required String track,
    String board = 'ALL',
    required int dayNumber,
    required int hourNumber,
    required String outputMode,
    String sourceUrl = '',
    String rawText = '',
    String imageBase64 = '',
    String imageMimeType = 'image/jpeg',
    String googleFormUrl = '',
    String phone = '',
  }) async {
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/api/testo/admin/resource/ai-generate'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'track': track,
          'board': board,
          'dayNumber': dayNumber,
          'hourNumber': hourNumber,
          'outputMode': outputMode,
          'sourceUrl': sourceUrl,
          'rawText': rawText,
          if (imageBase64.isNotEmpty) 'imageBase64': imageBase64,
          if (imageBase64.isNotEmpty) 'imageMimeType': imageMimeType,
          if (googleFormUrl.isNotEmpty) 'googleFormUrl': googleFormUrl,
          'phone': phone.replaceAll(RegExp(r'\D'), ''),
        }),
      ).timeout(const Duration(seconds: 40));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }

  /// List active Admin Broadcast Alerts across all modules
  static Future<Map<String, dynamic>> listAdminAlerts({
    String phone = '',
    String track = 'ALL',
  }) async {
    try {
      final clean10 = phone.replaceAll(RegExp(r'\D'), '');
      final uri = Uri.parse('$baseUrl/api/edu/alerts').replace(queryParameters: {
        if (clean10.isNotEmpty) 'phone': clean10,
        if (track.isNotEmpty) 'track': track,
        'limit': '20',
      });
      final res = await http.get(uri).timeout(const Duration(seconds: 7));
      if (res.statusCode == 200) {
        return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      }
    } catch (_) {}
    return {'success': false, 'alerts': <dynamic>[], 'unread_count': 0};
  }

  static Future<void> markAdminAlertsRead({required String phone, int? alertId}) async {
    try {
      final clean10 = phone.replaceAll(RegExp(r'\D'), '');
      if (clean10.length < 10) return;
      await http.post(
        Uri.parse('$baseUrl/api/edu/alerts/read'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': clean10,
          if (alertId != null) 'alertId': alertId,
        }),
      ).timeout(const Duration(seconds: 6));
    } catch (_) {}
  }

  static Future<Map<String, dynamic>> sendAdminBroadcastAlert({
    required String title,
    required String message,
    String priority = 'important',
    String targetTrack = 'ALL',
    bool sendTelegram = true,
    String phone = '',
  }) async {
    try {
      final clean10 = phone.replaceAll(RegExp(r'\D'), '');
      final res = await http.post(
        Uri.parse('$baseUrl/api/edu/admin/alerts/send'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'title': title,
          'message': message,
          'priority': priority,
          'target_track': targetTrack,
          'send_telegram': sendTelegram,
          'phone': clean10,
        }),
      ).timeout(const Duration(seconds: 15));
      return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (e) {
      return {'success': false, 'error': e.toString()};
    }
  }
}
