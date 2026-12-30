import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'main_layout.dart';
import '../features/auth/providers/auth_provider.dart';
import '../features/auth/screens/login_screen.dart';
import '../features/auth/screens/pin_lock_screen.dart';
import '../features/profile/screens/profile_screen.dart';
import '../features/home/screens/home_screen.dart';
import '../features/admin/screens/admin_screen.dart';
import '../features/teacho/screens/teacho_screen.dart';
import '../features/teacho/screens/tuto_admin_screen.dart';
import '../features/testo/screens/testo_screen.dart';
import '../features/career/screens/career_hub_screen.dart';
import '../features/education/screens/current_affairs_screen.dart';
import '../features/education/screens/edu_vault_analytics_screen.dart';
import '../features/education/screens/mains_writing_screen.dart';
import '../features/sia/screens/sia_screen.dart';
import '../features/onboarding/screens/biometric_setup_screen.dart';
import '../features/onboarding/screens/permissions_screen.dart';
import '../features/onboarding/screens/profile_setup_screen.dart';
import '../features/onboarding/screens/set_pin_screen.dart';
import '../features/onboarding/screens/module_selector_screen.dart';
import 'startup_screen.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final ociAuth = ref.watch(ociAuthStateProvider);

  return GoRouter(
    initialLocation: '/startup',
    redirect: (context, state) {
      final bool loggedIn = ociAuth.isLoggedIn;
      final bool loggingIn = state.matchedLocation == '/login';
      final bool isGuestRoute = state.matchedLocation.startsWith('/guest');

      if (!loggedIn && !isGuestRoute) return '/login';
      if (loggedIn && loggingIn) return '/startup';
      return null;
    },
    routes: [
      GoRoute(path: '/startup', builder: (context, state) => const StartupScreen()),
      GoRoute(path: '/login', builder: (context, state) => const LoginScreen()),
      GoRoute(path: '/lock', builder: (context, state) => const PinLockScreen()),
      GoRoute(path: '/guest/sia', builder: (context, state) => const SiaScreen(isGuestPreview: true)),
      GoRoute(path: '/onboarding/biometric', builder: (_, _) => const BiometricSetupScreen()),
      GoRoute(path: '/onboarding/permissions', builder: (_, _) => const PermissionsScreen()),
      GoRoute(path: '/onboarding/set-pin', builder: (_, _) => const SetPinScreen()),
      GoRoute(path: '/onboarding/profile', builder: (_, _) => const ProfileSetupScreen()),
      GoRoute(path: '/onboarding/modules', builder: (_, _) => const ModuleSelectorScreen()),
      ShellRoute(
        builder: (context, state, child) => MainLayout(child: child),
        routes: [
          GoRoute(path: '/home', builder: (context, state) => const HomeScreen()),
          GoRoute(path: '/dashboard', builder: (context, state) => const HomeScreen()),
          GoRoute(path: '/profile', builder: (context, state) => const ProfileScreen()),
          GoRoute(path: '/settings', builder: (context, state) => const ProfileScreen()),
          GoRoute(path: '/teacho', builder: (context, state) => const TeachoScreen()),
          GoRoute(path: '/tuto', builder: (context, state) => const TeachoScreen()),
          GoRoute(path: '/testo', builder: (context, state) => const TestoScreen()),
          GoRoute(
            path: '/edu/analytics',
            builder: (context, state) {
              final tab = state.uri.queryParameters['tab'] ?? 'analytics';
              final idx = tab == 'scholarships' ? 2 : (tab == 'vault' ? 1 : 0);
              return EduVaultAnalyticsScreen(initialTabIndex: idx);
            },
          ),
          GoRoute(path: '/edu/feed', builder: (context, state) => const CurrentAffairsScreen()),
          GoRoute(path: '/edu/mains', builder: (context, state) => const MainsWritingScreen()),
          GoRoute(path: '/admissions', builder: (context, state) => const CareerHubScreen()),
          GoRoute(path: '/career', builder: (context, state) => const CareerHubScreen()),
          GoRoute(path: '/jobo', builder: (context, state) => const CareerHubScreen()),
          GoRoute(path: '/sia', builder: (context, state) => const SiaScreen()),
          GoRoute(path: '/ai-assistant', builder: (context, state) => const SiaScreen()),
          GoRoute(path: '/ai_hub', builder: (context, state) => const SiaScreen()),
          GoRoute(path: '/admin', builder: (context, state) => const AdminScreen()),
          GoRoute(path: '/admin/tuto', builder: (context, state) => const TutOAdminScreen()),
          GoRoute(path: '/tuto_admin', builder: (context, state) => const TutOAdminScreen()),
        ],
      ),
    ],
  );
});
