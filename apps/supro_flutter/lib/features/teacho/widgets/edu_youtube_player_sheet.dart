import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

/// Extracts a valid 11-character YouTube video ID from any YouTube URL or raw ID.
String extractEduYouTubeVideoId(String rawInput) {
  final s = rawInput.trim();
  if (s.isEmpty) return '';
  final re = RegExp(
    r'(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s&#]*&)*v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})',
    caseSensitive: false,
  );
  final match = re.firstMatch(s);
  if (match != null && match.groupCount >= 1) {
    return match.group(1) ?? '';
  }
  final clean = s.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '');
  return RegExp(r'^[A-Za-z0-9_-]{11}$').hasMatch(clean) ? clean : '';
}

/// Distraction-free educational YouTube player with custom controls and
/// complete Pause/Ended shields that hide suggested videos and external links.
class EduYoutubePlayer extends StatefulWidget {
  final String videoUrlOrId;
  final String title;
  final bool autoPlay;
  final VoidCallback? onLessonCompleted;
  final bool allowMarkDoneAction;
  final VoidCallback? onMarkHourDone;

  const EduYoutubePlayer({
    super.key,
    required this.videoUrlOrId,
    required this.title,
    this.autoPlay = false,
    this.onLessonCompleted,
    this.allowMarkDoneAction = false,
    this.onMarkHourDone,
  });

  @override
  State<EduYoutubePlayer> createState() => _EduYoutubePlayerState();
}

class _EduYoutubePlayerState extends State<EduYoutubePlayer> {
  WebViewController? _controller;
  late String _videoId;
  String _playerState = 'LOADING'; // LOADING | READY | PLAYING | PAUSED | ENDED | ERROR
  double _currentTime = 0;
  double _duration = 0;
  double _playbackRate = 1.0;
  bool _endNotified = false;

  @override
  void initState() {
    super.initState();
    _videoId = extractEduYouTubeVideoId(widget.videoUrlOrId);
    _initController();
  }

  @override
  void didUpdateWidget(covariant EduYoutubePlayer oldWidget) {
    super.didUpdateWidget(oldWidget);
    final nextId = extractEduYouTubeVideoId(widget.videoUrlOrId);
    if (nextId != _videoId) {
      _videoId = nextId;
      _endNotified = false;
      _currentTime = 0;
      _duration = 0;
      _initController();
    }
  }

  void _initController() {
    if (_videoId.isEmpty) {
      setState(() => _playerState = 'ERROR');
      return;
    }

    _playerState = 'LOADING';
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFF050A14))
      ..setUserAgent(
        'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      )
      ..addJavaScriptChannel(
        'EduPlayerBridge',
        onMessageReceived: (JavaScriptMessage msg) {
          if (!mounted) return;
          try {
            final data = jsonDecode(msg.message) as Map<String, dynamic>;
            final st = data['state']?.toString() ?? '';
            final cur = (data['currentTime'] as num?)?.toDouble();
            final dur = (data['duration'] as num?)?.toDouble();
            setState(() {
              if (st.isNotEmpty) _playerState = st;
              if (cur != null && cur >= 0) _currentTime = cur;
              if (dur != null && dur > 0) _duration = dur;
            });
            if (st == 'ENDED' && !_endNotified) {
              _endNotified = true;
              widget.onLessonCompleted?.call();
            }
          } catch (_) {}
        },
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: (NavigationRequest request) {
            final url = request.url.toLowerCase();
            if (url.startsWith('https://crm.aisology.win') ||
                url.contains('youtube-nocookie.com/embed') ||
                url.contains('youtube.com/embed') ||
                url == 'about:blank') {
              return NavigationDecision.navigate;
            }
            return NavigationDecision.prevent;
          },
        ),
      );

    if (controller.platform is AndroidWebViewController) {
      (controller.platform as AndroidWebViewController).setMediaPlaybackRequiresUserGesture(false);
    }

    final safeId = jsonEncode(_videoId);
    final autoPlayFlag = widget.autoPlay ? 'true' : 'false';
    final html = '''
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #050a14; overflow: hidden; }
    #ytplayer { position: fixed; inset: 0; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div id="ytplayer"></div>
  <script src="https://www.youtube.com/iframe_api"></script>
  <script>
    var player = null;
    var pollTimer = null;
    var currentState = 'READY';

    function postBridge(stateName) {
      try {
        var cur = player && player.getCurrentTime ? player.getCurrentTime() : 0;
        var dur = player && player.getDuration ? player.getDuration() : 0;
        EduPlayerBridge.postMessage(JSON.stringify({ state: stateName, currentTime: cur, duration: dur }));
      } catch (e) {}
    }

    function onYouTubeIframeAPIReady() {
      player = new YT.Player('ytplayer', {
        host: 'https://www.youtube-nocookie.com',
        videoId: $safeId,
        playerVars: {
          controls: 0,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          playsinline: 1,
          fs: 0,
          disablekb: 1,
          origin: 'https://crm.aisology.win'
        },
        events: {
          onReady: function(ev) {
            currentState = 'READY';
            postBridge('READY');
            if ($autoPlayFlag) {
              try { ev.target.playVideo(); } catch (_) {}
            }
          },
          onStateChange: function(ev) {
            if (ev.data === 1) {
              currentState = 'PLAYING';
              postBridge('PLAYING');
              if (!pollTimer) {
                pollTimer = setInterval(function() { postBridge(currentState); }, 450);
              }
            } else if (ev.data === 2) {
              currentState = 'PAUSED';
              if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
              postBridge('PAUSED');
            } else if (ev.data === 0) {
              currentState = 'ENDED';
              if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
              postBridge('ENDED');
            }
          },
          onError: function() {
            currentState = 'ERROR';
            if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
            postBridge('ERROR');
          }
        }
      });
    }

    window.eduPlay = function() { if (player) { if (currentState === 'ENDED') player.seekTo(0, true); player.playVideo(); } };
    window.eduPause = function() { if (player) player.pauseVideo(); };
    window.eduSeekTo = function(sec) { if (player) { player.seekTo(sec, true); postBridge(currentState); } };
    window.eduSeekDelta = function(delta) {
      if (!player || !player.getCurrentTime) return;
      var cur = player.getCurrentTime() || 0;
      var dur = player.getDuration() || 0;
      var target = Math.max(0, dur > 0 ? Math.min(dur, cur + delta) : cur + delta);
      player.seekTo(target, true);
      postBridge(currentState);
    };
    window.eduSetRate = function(rate) { if (player && player.setPlaybackRate) player.setPlaybackRate(rate); };
  </script>
</body>
</html>
''';

    controller.loadHtmlString(html, baseUrl: 'https://crm.aisology.win');
    _controller = controller;
  }

  void _togglePlayPause() {
    if (_controller == null) return;
    if (_playerState == 'PLAYING') {
      _controller!.runJavaScript('window.eduPause && window.eduPause();');
    } else {
      _controller!.runJavaScript('window.eduPlay && window.eduPlay();');
    }
  }

  void _seekDelta(int seconds) {
    _controller?.runJavaScript('window.eduSeekDelta && window.eduSeekDelta($seconds);');
  }

  void _seekToSeconds(double seconds) {
    setState(() => _currentTime = seconds);
    _controller?.runJavaScript('window.eduSeekTo && window.eduSeekTo($seconds);');
  }

  void _cycleSpeed() {
    const speeds = [0.75, 1.0, 1.25, 1.5, 2.0];
    final nextIdx = (speeds.indexOf(_playbackRate) + 1) % speeds.length;
    final nextRate = speeds[nextIdx];
    setState(() => _playbackRate = nextRate);
    _controller?.runJavaScript('window.eduSetRate && window.eduSetRate($nextRate);');
  }

  String _fmt(double sec) {
    final s = sec < 0 ? 0 : sec.floor();
    final m = s ~/ 60;
    final r = s % 60;
    return '$m:${r < 10 ? '0' : ''}$r';
  }

  @override
  Widget build(BuildContext context) {
    final isPlaying = _playerState == 'PLAYING';
    final maxDur = _duration > 0 ? _duration : 1.0;
    final sliderVal = _currentTime.clamp(0.0, maxDur);

    return Container(
      decoration: BoxDecoration(
        color: const Color(0xFF070C18),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFF1E293B)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AspectRatio(
            aspectRatio: 16 / 9,
            child: Stack(
              children: [
                if (_controller != null && _videoId.isNotEmpty)
                  WebViewWidget(controller: _controller!),

                // Block upper YouTube bar / title / share / channel watermark taps
                Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  height: 46,
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: _togglePlayPause,
                    child: const SizedBox.expand(),
                  ),
                ),

                // Block bottom-right YouTube logo link
                Positioned(
                  bottom: 0,
                  right: 0,
                  width: 96,
                  height: 40,
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: _togglePlayPause,
                    child: const SizedBox.expand(),
                  ),
                ),

                // Full Pause / Ended / Ready Shield covering suggested-video overlays completely
                if (!isPlaying)
                  Positioned.fill(
                    child: Container(
                      color: const Color(0xEC050A14),
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                            decoration: BoxDecoration(
                              color: const Color(0xFF00D084).withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(99),
                              border: Border.all(color: const Color(0xFF00D084).withValues(alpha: 0.4)),
                            ),
                            child: const Text(
                              'AISOLOGY FOCUS PLAYER · NO SUGGESTIONS',
                              style: TextStyle(fontSize: 9, fontWeight: FontWeight.w900, color: Color(0xFF00D084)),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            _playerState == 'ENDED'
                                ? 'Lesson Complete! Great focus.'
                                : _playerState == 'ERROR'
                                    ? 'Video embed unavailable for this link'
                                    : _playerState == 'LOADING'
                                        ? 'Preparing distraction-free classroom...'
                                        : (_playerState == 'PAUSED' ? 'Paused · Zero Distractions' : widget.title),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Colors.white),
                          ),
                          const SizedBox(height: 10),
                          if (_playerState == 'LOADING')
                            const SizedBox(
                              width: 22,
                              height: 22,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF00D084)),
                            )
                          else
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              alignment: WrapAlignment.center,
                              children: [
                                if (_playerState != 'ERROR')
                                  ElevatedButton.icon(
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: const Color(0xFF00D084),
                                      foregroundColor: const Color(0xFF070C18),
                                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                    ),
                                    onPressed: _togglePlayPause,
                                    icon: Icon(
                                      _playerState == 'ENDED' ? LucideIcons.rotateCcw : LucideIcons.play,
                                      size: 14,
                                    ),
                                    label: Text(
                                      _playerState == 'ENDED'
                                          ? 'Replay'
                                          : (_playerState == 'PAUSED' ? 'Resume' : 'Play Lesson'),
                                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900),
                                    ),
                                  ),
                                if (widget.allowMarkDoneAction && widget.onMarkHourDone != null)
                                  OutlinedButton.icon(
                                    style: OutlinedButton.styleFrom(
                                      foregroundColor: const Color(0xFF6EE7B7),
                                      side: const BorderSide(color: Color(0xFF00D084)),
                                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                    ),
                                    onPressed: widget.onMarkHourDone,
                                    icon: const Icon(LucideIcons.circleCheck, size: 14),
                                    label: const Text(
                                      'Mark Hour Done',
                                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                    ),
                                  ),
                              ],
                            ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),

          // Custom Educational Control Strip
          Container(
            padding: const EdgeInsets.fromLTRB(10, 4, 10, 8),
            color: const Color(0xFF0B1324),
            child: Column(
              children: [
                SliderTheme(
                  data: SliderTheme.of(context).copyWith(
                    trackHeight: 2.5,
                    thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 5.5),
                    overlayShape: const RoundSliderOverlayShape(overlayRadius: 12),
                  ),
                  child: Slider(
                    value: sliderVal,
                    min: 0,
                    max: maxDur,
                    activeColor: const Color(0xFF00D084),
                    inactiveColor: const Color(0xFF1E293B),
                    onChanged: _duration > 0 ? _seekToSeconds : null,
                  ),
                ),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        InkWell(
                          onTap: _togglePlayPause,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                            decoration: BoxDecoration(
                              color: const Color(0xFF00D084),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Row(
                              children: [
                                Icon(isPlaying ? LucideIcons.pause : LucideIcons.play, size: 12, color: const Color(0xFF070C18)),
                                const SizedBox(width: 4),
                                Text(
                                  isPlaying ? 'Pause' : 'Play',
                                  style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, color: Color(0xFF070C18)),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        InkWell(
                          onTap: () => _seekDelta(-10),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                            decoration: BoxDecoration(color: const Color(0xFF1E293B), borderRadius: BorderRadius.circular(8)),
                            child: const Text('-10s', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Colors.white70)),
                          ),
                        ),
                        const SizedBox(width: 6),
                        InkWell(
                          onTap: () => _seekDelta(10),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                            decoration: BoxDecoration(color: const Color(0xFF1E293B), borderRadius: BorderRadius.circular(8)),
                            child: const Text('+10s', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Colors.white70)),
                          ),
                        ),
                      ],
                    ),
                    Row(
                      children: [
                        Text(
                          '${_fmt(_currentTime)} / ${_fmt(_duration)}',
                          style: const TextStyle(fontSize: 10, color: Color(0xFF94A3B8), fontFeatures: [FontFeature.tabularFigures()]),
                        ),
                        const SizedBox(width: 8),
                        InkWell(
                          onTap: _cycleSpeed,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              color: const Color(0xFF1E293B),
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(color: const Color(0xFF334155)),
                            ),
                            child: Text(
                              '${_playbackRate}x',
                              style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Color(0xFF38BDF8)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Modal Bottom Sheet wrapper for watching an hourly course video in-app without leaving TutO.
class EduYoutubePlayerSheet extends StatelessWidget {
  final String videoUrlOrId;
  final String title;
  final String subject;
  final int hourNumber;
  final int dayNumber;
  final VoidCallback? onMarkHourDone;

  const EduYoutubePlayerSheet({
    super.key,
    required this.videoUrlOrId,
    required this.title,
    required this.subject,
    required this.hourNumber,
    required this.dayNumber,
    this.onMarkHourDone,
  });

  static Future<void> show(
    BuildContext context, {
    required String videoUrlOrId,
    required String title,
    required String subject,
    required int hourNumber,
    required int dayNumber,
    VoidCallback? onMarkHourDone,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => EduYoutubePlayerSheet(
        videoUrlOrId: videoUrlOrId,
        title: title,
        subject: subject,
        hourNumber: hourNumber,
        dayNumber: dayNumber,
        onMarkHourDone: onMarkHourDone,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(
        color: Color(0xFF0A0F1E),
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
        border: Border(top: BorderSide(color: Color(0xFF1E293B))),
      ),
      padding: EdgeInsets.fromLTRB(16, 12, 16, 16 + MediaQuery.of(context).padding.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(color: const Color(0xFF334155), borderRadius: BorderRadius.circular(2)),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'DAY $dayNumber · HOUR $hourNumber · $subject',
                      style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Color(0xFF00D084)),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Colors.white),
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(LucideIcons.x, size: 18, color: Color(0xFF94A3B8)),
              ),
            ],
          ),
          const SizedBox(height: 12),
          EduYoutubePlayer(
            videoUrlOrId: videoUrlOrId,
            title: title,
            autoPlay: true,
            allowMarkDoneAction: onMarkHourDone != null,
            onMarkHourDone: () {
              Navigator.of(context).pop();
              onMarkHourDone?.call();
            },
          ),
        ],
      ),
    );
  }
}
