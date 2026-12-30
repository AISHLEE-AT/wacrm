import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import 'telegram_launcher.dart';

/// Shared 3D Sculpted AISOLOGY Brand Centerpiece & All Information Links.
/// Used on both LoginScreen (full stage) and HomeScreen (compact top stage).
class Aisology3dHero extends StatefulWidget {
  final bool compact;
  final String? subtitleOverride;

  const Aisology3dHero({
    super.key,
    this.compact = false,
    this.subtitleOverride,
  });

  @override
  State<Aisology3dHero> createState() => _Aisology3dHeroState();
}

class _Aisology3dHeroState extends State<Aisology3dHero>
    with TickerProviderStateMixin {
  late final AnimationController _floatCtrl;
  late final AnimationController _heartbeatCtrl;
  double _tiltX = 0.09;
  double _tiltY = -0.06;

  @override
  void initState() {
    super.initState();
    _floatCtrl = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 6),
    )..repeat();
    _heartbeatCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2200),
    )..repeat();
  }

  @override
  void dispose() {
    _heartbeatCtrl.dispose();
    _floatCtrl.dispose();
    super.dispose();
  }

  /// Smooth cardiac lub-dub waveform in [0.0, 1.0].
  double _heartbeatPulse(double t) {
    final lub = math.exp(-math.pow((t - 0.14) / 0.045, 2));
    final dub = 1.35 * math.exp(-math.pow((t - 0.30) / 0.055, 2));
    return math.min(1.0, (lub + dub) / 1.35);
  }

  List<Shadow> _buildAmbientGlow(bool compact, double pulse) {
    return [
      Shadow(
        color: Colors.black.withValues(alpha: 0.72),
        offset: Offset(0, compact ? 6 : 10),
        blurRadius: compact ? 10 : 16,
      ),
      Shadow(
        color: Color.lerp(
          const Color(0xFF10B981),
          const Color(0xFF38BDF8),
          pulse,
        )!.withValues(alpha: 0.40 + pulse * 0.35),
        offset: Offset.zero,
        blurRadius: (compact ? 14 : 24) + pulse * (compact ? 6 : 18),
      ),
    ];
  }

  Widget _buildWordmark(double fontSize, double letterSpacing, bool compact) {
    final depthUnit = compact ? 0.68 : 1.05;
    const extrusionColors = <Color>[
      Color(0xFF022C22),
      Color(0xFF064E3B),
      Color(0xFF065F46),
      Color(0xFF047857),
      Color(0xFF059669),
      Color(0xFF10B981),
    ];

    TextStyle baseFaceStyle(Color? color, {List<Shadow>? shadows}) => TextStyle(
          fontSize: fontSize,
          fontWeight: FontWeight.w900,
          color: color,
          letterSpacing: letterSpacing,
          height: 1.0,
          shadows: shadows,
        );

    return GestureDetector(
      onPanUpdate: (d) {
        setState(() {
          _tiltY = (_tiltY + d.delta.dx * 0.005).clamp(-0.28, 0.28);
          _tiltX = (_tiltX - d.delta.dy * 0.005).clamp(-0.24, 0.24);
        });
      },
      onPanEnd: (_) => setState(() {
        _tiltX = 0.14;
        _tiltY = -0.07;
      }),
      child: AnimatedBuilder(
        animation: Listenable.merge([_floatCtrl, _heartbeatCtrl]),
        builder: (context, _) {
          final wave = math.sin(_floatCtrl.value * 2 * math.pi);
          final pulse = _heartbeatPulse(_heartbeatCtrl.value);
          final scale = 1.0 + pulse * (compact ? 0.022 : 0.04);
          return Center(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Padding(
                padding: EdgeInsets.symmetric(horizontal: 8, vertical: compact ? 4 : 8),
                child: Transform(
                  alignment: Alignment.center,
                  transform: Matrix4.identity()
                    ..setEntry(3, 2, 0.0022)
                    ..rotateX((_tiltX == 0.09 ? 0.14 : _tiltX) + wave * 0.028)
                    ..rotateY((_tiltY == -0.06 ? -0.07 : _tiltY) +
                        math.cos(_floatCtrl.value * 2 * math.pi) * 0.032)
                    ..scaleByDouble(scale, scale, 1.0, 1.0),
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      // Soft ambient neon backlight + deep drop shadow
                      Transform.translate(
                        offset: Offset(2.0 * depthUnit, 7.5 * depthUnit),
                        child: Text(
                          'AISOLOGY',
                          textAlign: TextAlign.center,
                          style: baseFaceStyle(
                            Colors.black.withValues(alpha: 0.45),
                            shadows: _buildAmbientGlow(compact, pulse),
                          ),
                        ),
                      ),
                      // Multi-layer physical 3D extruded bevel slices (back-to-front)
                      for (int i = 0; i < extrusionColors.length; i++)
                        Transform.translate(
                          offset: Offset(
                            (extrusionColors.length - i) * 0.46 * depthUnit,
                            (extrusionColors.length - i) * 1.12 * depthUnit,
                          ),
                          child: Text(
                            'AISOLOGY',
                            textAlign: TextAlign.center,
                            style: baseFaceStyle(extrusionColors[i]),
                          ),
                        ),
                      // Specular top-left highlight bevel
                      Transform.translate(
                        offset: Offset(-0.65 * depthUnit, -0.65 * depthUnit),
                        child: Text(
                          'AISOLOGY',
                          textAlign: TextAlign.center,
                          style: baseFaceStyle(const Color(0xFFCCFBF1)),
                        ),
                      ),
                      // Sculpted metallic gradient front face (isolated from extrusion layers)
                      ShaderMask(
                        blendMode: BlendMode.srcIn,
                        shaderCallback: (bounds) => const LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [
                            Color(0xFFFFFFFF),
                            Color(0xFFF0FDF4),
                            Color(0xFFA7F3D0),
                            Color(0xFF6EE7B7),
                          ],
                          stops: [0.0, 0.42, 0.78, 1.0],
                        ).createShader(bounds),
                        child: Text(
                          'AISOLOGY',
                          textAlign: TextAlign.center,
                          style: baseFaceStyle(Colors.white),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildLogoCrest(double size) {
    return AnimatedBuilder(
      animation: _heartbeatCtrl,
      builder: (context, child) {
        final pulse = _heartbeatPulse(_heartbeatCtrl.value);
        final scale = 1.0 + pulse * (widget.compact ? 0.06 : 0.12);
        return Transform.scale(
          scale: scale,
          child: Container(
            width: size,
            height: size,
            decoration: BoxDecoration(
              color: const Color(0xFF0A0F1E),
              borderRadius: BorderRadius.circular(size * 0.28),
              border: Border.all(
                color: Color.lerp(
                  const Color(0xFF10B981),
                  const Color(0xFF38BDF8),
                  pulse,
                )!.withValues(alpha: 0.65 + pulse * 0.3),
                width: widget.compact ? 1.5 : 2.2,
              ),
              boxShadow: [
                BoxShadow(
                  color: const Color(0xFF10B981).withValues(alpha: 0.32 + pulse * 0.42),
                  blurRadius: (widget.compact ? 12 : 22) + pulse * (widget.compact ? 8 : 22),
                  spreadRadius: (widget.compact ? 0 : 2) + pulse * (widget.compact ? 1 : 4),
                ),
                BoxShadow(
                  color: const Color(0xFF38BDF8).withValues(alpha: pulse * 0.36),
                  blurRadius: (widget.compact ? 10 : 24) * pulse,
                ),
              ],
            ),
            child: child,
          ),
        );
      },
      child: ClipRRect(
        borderRadius: BorderRadius.circular(size * 0.25),
        child: Image.asset(
          'assets/logo.png',
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => Center(
            child: Icon(
              LucideIcons.sparkles,
              color: const Color(0xFF10B981),
              size: size * 0.48,
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.compact) {
      return SizedBox(
        width: double.infinity,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            _buildLogoCrest(58),
            const SizedBox(height: 12),
            _buildWordmark(31, 4.0, true),
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 5),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A).withValues(alpha: 0.78),
                borderRadius: BorderRadius.circular(999),
                border: Border.all(
                  color: const Color(0xFF10B981).withValues(alpha: 0.35),
                ),
              ),
              child: Text(
                (widget.subtitleOverride ?? 'The Study of Super-Intelligence').toUpperCase(),
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 9.0,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFFD1FAE5),
                  letterSpacing: 1.2,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return SizedBox(
      width: double.infinity,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          _buildLogoCrest(84),
          const SizedBox(height: 20),
          _buildWordmark(42, 5.6, false),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 6),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A).withValues(alpha: 0.78),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(
                color: const Color(0xFF10B981).withValues(alpha: 0.35),
              ),
            ),
            child: const Text(
              'THE STUDY OF SUPER-INTELLIGENCE',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 9.5,
                fontWeight: FontWeight.w800,
                color: Color(0xFFD1FAE5),
                letterSpacing: 1.4,
              ),
            ),
          ),
          if (widget.subtitleOverride != null && widget.subtitleOverride!.trim().isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              widget.subtitleOverride!,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
                color: Colors.white.withValues(alpha: 0.72),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _InfoLinkSpec {
  final String label;
  final String sub;
  final IconData icon;
  final Color color;
  final String? internalRoute;
  final String? externalUrl;
  final bool isTelegram;

  const _InfoLinkSpec({
    required this.label,
    required this.sub,
    required this.icon,
    required this.color,
    this.internalRoute,
    this.externalUrl,
    this.isTelegram = false,
  });
}

Future<void> _launchLink(BuildContext context, _InfoLinkSpec spec, bool authenticated) async {
  if (spec.isTelegram) {
    await TelegramLauncher.openBot(context, rawUrl: spec.externalUrl!);
    return;
  }
  if (authenticated && spec.internalRoute != null) {
    context.push(spec.internalRoute!);
    return;
  }
  if (!authenticated && spec.internalRoute == '/guest/sia') {
    context.push('/guest/sia');
    return;
  }
  if (spec.externalUrl != null) {
    final uri = Uri.parse(spec.externalUrl!);
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }
}

List<_InfoLinkSpec> _buildSpecs() => const [
      _InfoLinkSpec(
        label: 'SIA AI Tutor',
        sub: 'Ask Tutor & Civic',
        icon: LucideIcons.sparkles,
        color: Color(0xFF10B981),
        internalRoute: '/guest/sia',
        externalUrl: 'https://aisology.win/sia',
      ),
      _InfoLinkSpec(
        label: 'TestO 300×8',
        sub: 'NEET & TNPSC CBT',
        icon: LucideIcons.graduationCap,
        color: Color(0xFF38BDF8),
        internalRoute: '/testo',
        externalUrl: 'https://aisology.win/testo',
      ),
      _InfoLinkSpec(
        label: 'Admissions Hub',
        sub: 'TNEA & NEET Cutoffs',
        icon: LucideIcons.compass,
        color: Color(0xFFF59E0B),
        internalRoute: '/admissions',
        externalUrl: 'https://aisology.win/sia',
      ),
      _InfoLinkSpec(
        label: '365×8 Courses',
        sub: 'LKG–12 & College',
        icon: LucideIcons.bookOpen,
        color: Color(0xFF0EA5E9),
        internalRoute: '/tuto',
        externalUrl: 'https://aisology.win',
      ),
      _InfoLinkSpec(
        label: 'WhatsApp AI',
        sub: '+91 63810 29380',
        icon: LucideIcons.messageCircle,
        color: Color(0xFF34D399),
        externalUrl: 'https://wa.me/916381029380?text=Hi%20AISOLOGY',
      ),
      _InfoLinkSpec(
        label: 'Telegram ₹0',
        sub: '@Aishleetech_bot',
        icon: LucideIcons.send,
        color: Color(0xFF38BDF8),
        externalUrl: 'https://t.me/Aishleetech_bot',
        isTelegram: true,
      ),
      _InfoLinkSpec(
        label: 'aisology.win',
        sub: 'Web Portal & APK',
        icon: LucideIcons.globe,
        color: Color(0xFFA78BFA),
        externalUrl: 'https://aisology.win',
      ),
      _InfoLinkSpec(
        label: 'Support & Policy',
        sub: 'hello@aisology.win',
        icon: LucideIcons.shieldCheck,
        color: Color(0xFF94A3B8),
        externalUrl: 'https://aisology.win/privacy',
      ),
    ];

/// Clean card listing all AISOLOGY official domain & portal links.
class AisologyInfoLinksCard extends StatelessWidget {
  final bool authenticated;

  const AisologyInfoLinksCard({super.key, this.authenticated = false});

  @override
  Widget build(BuildContext context) {
    final specs = _buildSpecs();
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFF0D1526),
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'ALL INFORMATION LINKS',
                style: TextStyle(
                  color: Color(0xFF34D399),
                  fontSize: 10,
                  fontWeight: FontWeight.w900,
                  letterSpacing: 1.3,
                ),
              ),
              Text(
                'aisology.win',
                style: TextStyle(
                  color: Colors.white.withValues(alpha: 0.45),
                  fontSize: 10,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              crossAxisSpacing: 8,
              mainAxisSpacing: 8,
              childAspectRatio: 2.65,
            ),
            itemCount: specs.length,
            itemBuilder: (context, idx) {
              final s = specs[idx];
              return InkWell(
                onTap: () => _launchLink(context, s, authenticated),
                borderRadius: BorderRadius.circular(13),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                  decoration: BoxDecoration(
                    color: const Color(0xFF111C33),
                    borderRadius: BorderRadius.circular(13),
                    border: Border.all(color: s.color.withValues(alpha: 0.22)),
                  ),
                  child: Row(
                    children: [
                      Icon(s.icon, size: 15, color: s.color),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              s.label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 11.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            Text(
                              s.sub,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Color(0xFF94A3B8),
                                fontSize: 9.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}

void showAisologyInfoSheet(BuildContext context, {bool authenticated = true}) {
  showModalBottomSheet<void>(
    context: context,
    backgroundColor: const Color(0xFF0A0F1E),
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 40,
              height: 4,
              margin: const EdgeInsets.only(bottom: 14),
              decoration: BoxDecoration(
                color: Colors.white24,
                borderRadius: BorderRadius.circular(999),
              ),
            ),
            const Aisology3dHero(compact: true),
            const SizedBox(height: 14),
            AisologyInfoLinksCard(authenticated: authenticated),
            const SizedBox(height: 10),
            const AisologyBrandFooter(),
          ],
        ),
      ),
    ),
  );
}

class AisologyBrandFooter extends StatelessWidget {
  final bool showBorderTop;
  const AisologyBrandFooter({super.key, this.showBorderTop = true});

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: const Color(0xFF060A14),
      child: SafeArea(
        top: false,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              begin: Alignment.centerLeft,
              end: Alignment.centerRight,
              colors: [
                Color(0x2810B981),
                Color(0x220EA5E9),
                Color(0x22A855F7),
              ],
            ),
            border: showBorderTop
                ? const Border(top: BorderSide(color: Color(0x6610B981), width: 1.0))
                : null,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              ShaderMask(
                blendMode: BlendMode.srcIn,
                shaderCallback: (bounds) => const LinearGradient(
                  colors: [Color(0xFF34D399), Color(0xFF38BDF8), Color(0xFFC084FC)],
                ).createShader(bounds),
                child: const Text(
                  'AISOLOGY — The Study of Super-Intelligence',
                  textAlign: TextAlign.center,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 10.0,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                    letterSpacing: 0.25,
                  ),
                ),
              ),
              const SizedBox(height: 2),
              const Text(
                'Powered by Aishlee Technology',
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 9.4,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFFFBBF24),
                  letterSpacing: 0.2,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
