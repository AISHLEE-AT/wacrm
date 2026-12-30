import 'package:flutter/material.dart';

/// Renders an illustration asset with consistent focal alignment and a smooth
/// gradient feather so artwork integrates cleanly with dark card surfaces.
class AisologyBlendedImage extends StatelessWidget {
  final String assetPath;
  final Color blendColor;
  final Axis fadeDirection;
  final Alignment alignment;
  final BoxFit fit;

  const AisologyBlendedImage({
    super.key,
    required this.assetPath,
    this.blendColor = const Color(0xFF0D1526),
    this.fadeDirection = Axis.vertical,
    this.alignment = const Alignment(0, -0.35),
    this.fit = BoxFit.cover,
  });

  @override
  Widget build(BuildContext context) {
    final isVert = fadeDirection == Axis.vertical;
    return Stack(
      fit: StackFit.expand,
      children: [
        ColoredBox(color: const Color(0xFF080D1B)),
        Image.asset(
          assetPath,
          fit: fit,
          alignment: alignment,
          gaplessPlayback: true,
          filterQuality: FilterQuality.medium,
        ),
        DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: isVert ? Alignment.topCenter : Alignment.centerLeft,
              end: isVert ? Alignment.bottomCenter : Alignment.centerRight,
              stops: const [0.0, 0.55, 1.0],
              colors: [
                blendColor.withValues(alpha: 0.04),
                blendColor.withValues(alpha: 0.42),
                blendColor,
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Compact edge-feathered module banner pairing pictorial art with matched
/// badge/title/subtitle typography and card foreground-background contrast.
class AisologyModuleHeroStrip extends StatelessWidget {
  final String assetPath;
  final Color accentColor;
  final String title;
  final String subtitle;
  final IconData? badgeIcon;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry margin;

  const AisologyModuleHeroStrip({
    super.key,
    required this.assetPath,
    required this.accentColor,
    required this.title,
    required this.subtitle,
    this.badgeIcon,
    this.onTap,
    this.margin = EdgeInsets.zero,
  });

  @override
  Widget build(BuildContext context) {
    const surfaceBg = Color(0xFF0D1526);
    final card = Container(
      margin: margin,
      decoration: BoxDecoration(
        color: surfaceBg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: accentColor.withValues(alpha: 0.42)),
        gradient: LinearGradient(
          begin: Alignment.centerLeft,
          end: Alignment.centerRight,
          colors: [
            const Color(0xFF080D1B),
            Color.lerp(surfaceBg, accentColor, 0.08) ?? surfaceBg,
          ],
        ),
        boxShadow: [
          BoxShadow(
            color: accentColor.withValues(alpha: 0.10),
            blurRadius: 14,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      clipBehavior: Clip.antiAlias,
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              width: 108,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  AisologyBlendedImage(
                    assetPath: assetPath,
                    blendColor: Color.lerp(surfaceBg, accentColor, 0.05) ?? surfaceBg,
                    fadeDirection: Axis.horizontal,
                  ),
                  if (badgeIcon != null)
                    Positioned(
                      top: 6,
                      left: 6,
                      child: Container(
                        padding: const EdgeInsets.all(4),
                        decoration: BoxDecoration(
                          color: const Color(0xCC060A14),
                          borderRadius: BorderRadius.circular(7),
                          border: Border.all(color: accentColor.withValues(alpha: 0.5)),
                        ),
                        child: Icon(badgeIcon, size: 12, color: accentColor),
                      ),
                    ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(6, 10, 12, 10),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: Color.lerp(accentColor, Colors.white, 0.28) ?? accentColor,
                        fontSize: 12,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: Color(0xFFCBD5E1),
                        fontSize: 10.5,
                        height: 1.32,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );

    if (onTap == null) return card;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: card,
    );
  }
}
