import 'package:shared_preferences/shared_preferences.dart';

/// In-memory + local persistence state for App PIN Lock gating.
class SessionLock {
  static bool unlockedThisSession = false;

  static void markUnlocked() {
    unlockedThisSession = true;
  }

  static void lockNow() {
    unlockedThisSession = false;
  }

  static Future<bool> isLockEnabledLocally() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool('supro_pin_lock_enabled') ?? true;
  }

  static Future<void> setLockEnabledLocally(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('supro_pin_lock_enabled', enabled);
  }
}
