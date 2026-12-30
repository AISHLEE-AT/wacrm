import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/env.dart';

class SiaCommodityTab extends StatefulWidget {
  final String userPhone;
  const SiaCommodityTab({super.key, required this.userPhone});

  @override
  State<SiaCommodityTab> createState() => _SiaCommodityTabState();
}

class _SiaCommodityTabState extends State<SiaCommodityTab> with AutomaticKeepAliveClientMixin {
  String _commodity = 'milk'; // 'milk' | 'flower'
  String _roleView = 'customer'; // 'customer' | 'vendor'
  String _liveStatus = '🟢 Live Sync Ready';

  bool _loading = false;
  String _vendorStatus = '';
  List<Map<String, dynamic>> _customerEntries = [];
  Map<String, dynamic> _customerSummary = {};
  List<Map<String, dynamic>> _vendorParties = [];
  Map<String, dynamic> _vendorSummary = {};
  String? _selectedPartyId;
  String _entrySession = 'morning';
  String _partyRole = 'collector';
  String _rateSession = 'all';

  final TextEditingController _selfVendorCtrl = TextEditingController();
  final TextEditingController _selfQtyCtrl = TextEditingController();
  final TextEditingController _selfRateCtrl = TextEditingController();

  final TextEditingController _entryQtyCtrl = TextEditingController();
  final TextEditingController _entryRateCtrl = TextEditingController();
  final TextEditingController _rateAmtCtrl = TextEditingController();
  final TextEditingController _partyNameCtrl = TextEditingController();
  final TextEditingController _partyPhoneCtrl = TextEditingController();
  final TextEditingController _partyUnitCtrl = TextEditingController(text: 'Litre');
  final TextEditingController _partyDefRateCtrl = TextEditingController();

  http.Client? _sseClient;
  StreamSubscription<String>? _sseSub;
  Timer? _syncTimer;

  String get _base => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  String get _todayIso => DateTime.now().toIso8601String().substring(0, 10);
  String get _monthStartIso => '${_todayIso.substring(0, 7)}-01';

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _refreshData();
    _connectLiveSse();
    _syncTimer = Timer.periodic(const Duration(seconds: 12), (_) {
      if (mounted) _refreshData(silent: true);
    });
  }

  @override
  void didUpdateWidget(covariant SiaCommodityTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.userPhone != oldWidget.userPhone && widget.userPhone.isNotEmpty) {
      _refreshData();
      _connectLiveSse();
    }
  }

  @override
  void dispose() {
    _syncTimer?.cancel();
    _sseSub?.cancel();
    _sseClient?.close();
    _selfVendorCtrl.dispose();
    _selfQtyCtrl.dispose();
    _selfRateCtrl.dispose();
    _entryQtyCtrl.dispose();
    _entryRateCtrl.dispose();
    _rateAmtCtrl.dispose();
    _partyNameCtrl.dispose();
    _partyPhoneCtrl.dispose();
    _partyUnitCtrl.dispose();
    _partyDefRateCtrl.dispose();
    super.dispose();
  }

  Future<void> _connectLiveSse() async {
    final cleanPhone = widget.userPhone.replaceAll(RegExp(r'\D'), '');
    if (cleanPhone.length < 10) return;
    final clean10 = cleanPhone.substring(cleanPhone.length - 10);
    try {
      _sseClient?.close();
      _sseClient = http.Client();
      final req = http.Request('GET', Uri.parse('$_base/api/sia/toolbox/ledger/stream?phone=$clean10'));
      final streamed = await _sseClient!.send(req);
      if (streamed.statusCode == 200) {
        if (mounted) setState(() => _liveStatus = '🟢 Live Sync Connected');
        _sseSub = streamed.stream.transform(utf8.decoder).listen((chunk) {
          if (chunk.contains('event: commodity_sync')) {
            if (mounted) {
              setState(() => _liveStatus = '⚡ Live Vendor Update Synced Just Now!');
            }
            _refreshData(silent: true);
          }
        }, onError: (_) {});
      }
    } catch (_) {}
  }

  Future<void> _refreshData({bool silent = false}) async {
    if (widget.userPhone.trim().isEmpty) return;
    if (!silent && mounted) setState(() => _loading = true);
    try {
      if (_roleView == 'vendor') {
        final res = await http
            .get(Uri.parse('$_base/api/sia/toolbox/ledger/vendor?phone=${Uri.encodeComponent(widget.userPhone)}&commodity=$_commodity&from=$_monthStartIso&to=$_todayIso'))
            .timeout(const Duration(seconds: 7));
        if (res.statusCode == 200 && mounted) {
          final data = jsonDecode(res.body) as Map<String, dynamic>;
          final list = ((data['parties'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
          setState(() {
            _vendorParties = list;
            _vendorSummary = Map<String, dynamic>.from((data['summary'] as Map?) ?? {});
            if (list.isNotEmpty && (_selectedPartyId == null || !list.any((p) => '${p['id']}' == _selectedPartyId))) {
              _selectedPartyId = '${list.first['id']}';
            }
          });
        }
      } else {
        final res = await http
            .get(Uri.parse('$_base/api/sia/toolbox/my-account?phone=${Uri.encodeComponent(widget.userPhone)}&commodity=$_commodity&from=$_monthStartIso&to=$_todayIso'))
            .timeout(const Duration(seconds: 7));
        if (res.statusCode == 200 && mounted) {
          final data = jsonDecode(res.body) as Map<String, dynamic>;
          final list = ((data['entries'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
          setState(() {
            _customerEntries = list;
            _customerSummary = Map<String, dynamic>.from((data['summary'] as Map?) ?? {});
          });
        }
      }
    } catch (_) {}
    if (!silent && mounted) setState(() => _loading = false);
  }

  Future<void> _saveParty() async {
    final name = _partyNameCtrl.text.trim();
    if (name.isEmpty || widget.userPhone.isEmpty) return;
    try {
      final res = await http.post(
        Uri.parse('$_base/api/sia/toolbox/ledger/party'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'vendorPhone': widget.userPhone,
          'commodityType': _commodity,
          'vendorRole': _partyRole,
          'partyName': name,
          'partyPhone': _partyPhoneCtrl.text.trim(),
          'unitLabel': _partyUnitCtrl.text.trim().isNotEmpty ? _partyUnitCtrl.text.trim() : (_commodity == 'flower' ? 'Kg' : 'Litre'),
          'defaultRate': _partyDefRateCtrl.text.trim().isNotEmpty ? double.tryParse(_partyDefRateCtrl.text.trim()) : null,
        }),
      );
      if (res.statusCode == 200) {
        _partyNameCtrl.clear();
        _partyPhoneCtrl.clear();
        _partyDefRateCtrl.clear();
        setState(() => _vendorStatus = '✅ Added "$name"! Ready for daily entries.');
        await _refreshData();
      }
    } catch (e) {
      setState(() => _vendorStatus = '❌ $e');
    }
  }

  Future<void> _recordEntry() async {
    final qty = double.tryParse(_entryQtyCtrl.text.trim()) ?? 0;
    if (_selectedPartyId == null || qty <= 0) {
      setState(() => _vendorStatus = 'Select contact & enter quantity > 0.');
      return;
    }
    try {
      final res = await http.post(
        Uri.parse('$_base/api/sia/toolbox/ledger/entry'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'vendorPhone': widget.userPhone,
          'partyId': _selectedPartyId,
          'commodityType': _commodity,
          'entryDate': _todayIso,
          'session': _entrySession,
          'quantity': qty,
          'ratePerUnit': _entryRateCtrl.text.trim().isNotEmpty ? double.tryParse(_entryRateCtrl.text.trim()) : null,
        }),
      );
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode == 200 && data['success'] == true) {
        _entryQtyCtrl.clear();
        final e = (data['entry'] as Map?) ?? {};
        setState(() {
          _vendorStatus = e['rate_per_unit'] != null
              ? '✅ Saved ${e['quantity']} ${e['unit_label']} = ₹${e['amount']} (Instant live sync active!)'
              : '✅ Saved ${e['quantity']} ${e['unit_label']} (Rate pending — apply rate later to auto-calculate)';
        });
        await _refreshData();
      }
    } catch (e) {
      setState(() => _vendorStatus = '❌ $e');
    }
  }

  Future<void> _applyDailyRate() async {
    final rate = double.tryParse(_rateAmtCtrl.text.trim()) ?? 0;
    if (rate <= 0) {
      setState(() => _vendorStatus = 'Enter a positive rate per unit (₹).');
      return;
    }
    try {
      final res = await http.post(
        Uri.parse('$_base/api/sia/toolbox/ledger/rate'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'vendorPhone': widget.userPhone,
          'commodityType': _commodity,
          'dateFrom': _monthStartIso,
          'dateTo': _todayIso,
          'session': _rateSession,
          'ratePerUnit': rate,
        }),
      );
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode == 200 && data['success'] == true) {
        setState(() => _vendorStatus = '✅ Applied ₹$rate across month -> Updated ${data['recalculated_entries'] ?? 0} entries & notified ${data['affected_customers'] ?? 0} app user(s)!');
        await _refreshData();
      }
    } catch (e) {
      setState(() => _vendorStatus = '❌ $e');
    }
  }

  Future<void> _saveSelfEntry() async {
    final qty = double.tryParse(_selfQtyCtrl.text.trim()) ?? 0;
    if (qty <= 0 || widget.userPhone.isEmpty) return;
    try {
      await http.post(
        Uri.parse('$_base/api/sia/toolbox/my-account/entry'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'phone': widget.userPhone,
          'vendorName': _selfVendorCtrl.text.trim().isNotEmpty ? _selfVendorCtrl.text.trim() : 'Local Vendor',
          'commodityType': _commodity,
          'entryDate': _todayIso,
          'session': _entrySession,
          'quantity': qty,
          'ratePerUnit': _selfRateCtrl.text.trim().isNotEmpty ? double.tryParse(_selfRateCtrl.text.trim()) : null,
        }),
      );
      _selfQtyCtrl.clear();
      await _refreshData();
    } catch (_) {}
  }

  Future<void> _showPartyBillSheet(Map<String, dynamic> party) async {
    final pid = '${party['id']}';
    final res = await http.get(Uri.parse('$_base/api/sia/toolbox/ledger/bill/$pid?from=$_monthStartIso&to=$_todayIso'));
    if (res.statusCode != 200 || !mounted) return;
    final stmt = jsonDecode(res.body) as Map<String, dynamic>;
    final tot = (stmt['totals'] as Map?) ?? {};
    final rows = ((stmt['entries'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final pdfUrl = '$_base/api/sia/toolbox/ledger/bill/$pid/pdf?from=$_monthStartIso&to=$_todayIso';
    final waText = (stmt['whatsapp_share_text'] ?? '').toString();

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF0D1526),
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('🧾 Bill: ${party['party_name']}', style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900)),
              Text(
                'Qty: ${tot['total_quantity']} ${party['unit_label']} · Gross: ₹${tot['gross_amount']} · Bal: ₹${tot['balance_amount']}',
                style: const TextStyle(color: Color(0xFF34D399), fontSize: 12, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 10),
              ConstrainedBox(
                constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.36),
                child: rows.isEmpty
                    ? const Text('No entries recorded in this range.', style: TextStyle(color: Color(0xFF94A3B8)))
                    : ListView.builder(
                        shrinkWrap: true,
                        itemCount: rows.length,
                        itemBuilder: (_, idx) {
                          final r = rows[idx];
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 4),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text('${'${r['entry_date']}'.substring(0, 10)} (${r['session']}) · ${r['quantity']} ${r['unit_label']}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                                Text(r['rate_per_unit'] != null ? '₹${r['rate_per_unit']} = ₹${r['amount']}' : 'Pending', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                              ],
                            ),
                          );
                        },
                      ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: () => launchUrl(Uri.parse(pdfUrl), mode: LaunchMode.externalApplication),
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF38BDF8), foregroundColor: Colors.black),
                      icon: const Icon(LucideIcons.fileText, size: 15),
                      label: const Text('Bill PDF', style: TextStyle(fontWeight: FontWeight.w900)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: () => launchUrl(Uri.parse('https://api.whatsapp.com/send?text=${Uri.encodeComponent(waText)}'), mode: LaunchMode.externalApplication),
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                      icon: const Icon(LucideIcons.share2, size: 15),
                      label: const Text('WhatsApp', style: TextStyle(fontWeight: FontWeight.w900)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: () async {
                  await http.post(Uri.parse('$_base/api/sia/toolbox/ledger/bill/$pid/send-telegram'), headers: {'Content-Type': 'application/json'}, body: jsonEncode({'from': _monthStartIso, 'to': _todayIso}));
                  if (ctx.mounted) Navigator.pop(ctx);
                },
                icon: const Icon(LucideIcons.send, size: 14, color: Color(0xFF38BDF8)),
                label: const Text('Send PDF on Telegram', style: TextStyle(color: Color(0xFF38BDF8))),
              ),
            ],
          ),
        ),
      ),
    );
  }

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
        filled: true,
        fillColor: const Color(0xFF0F172A),
        contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF1E293B))),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF1E293B))),
      );

  Widget _kpiCard(String lbl, String val, Color col) => Expanded(
        child: Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(12), border: Border.all(color: col.withValues(alpha: 0.35))),
          child: Column(
            children: [
              Text(val, style: TextStyle(color: col, fontSize: 14, fontWeight: FontWeight.w900)),
              const SizedBox(height: 2),
              Text(lbl, style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10), overflow: TextOverflow.ellipsis),
            ],
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final defUnit = _commodity == 'flower' ? 'Kg' : 'Litre';
    final icon = _commodity == 'flower' ? '🌸' : '🥛';
    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            ChoiceChip(
              label: const Text('🥛 Milk', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
              selected: _commodity == 'milk',
              selectedColor: const Color(0xFF10B981),
              onSelected: (_) {
                setState(() {
                  _commodity = 'milk';
                  _partyUnitCtrl.text = 'Litre';
                });
                _refreshData();
              },
            ),
            ChoiceChip(
              label: const Text('🌸 Flower', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
              selected: _commodity == 'flower',
              selectedColor: const Color(0xFFEC4899),
              onSelected: (_) {
                setState(() {
                  _commodity = 'flower';
                  _partyUnitCtrl.text = 'Kg';
                });
                _refreshData();
              },
            ),
            ChoiceChip(
              label: const Text('👤 My Live Acct', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
              selected: _roleView == 'customer',
              selectedColor: const Color(0xFF38BDF8),
              onSelected: (_) {
                setState(() => _roleView = 'customer');
                _refreshData();
              },
            ),
            ChoiceChip(
              label: const Text('🏪 Vendor Billing', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
              selected: _roleView == 'vendor',
              selectedColor: const Color(0xFFF59E0B),
              onSelected: (_) {
                setState(() => _roleView = 'vendor');
                _refreshData();
              },
            ),
          ],
        ),
        const SizedBox(height: 6),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(_liveStatus, style: const TextStyle(color: Color(0xFF34D399), fontSize: 11, fontWeight: FontWeight.w800)),
            IconButton(icon: const Icon(LucideIcons.refreshCw, size: 15, color: Color(0xFF38BDF8)), onPressed: _refreshData),
          ],
        ),
        if (_loading) const LinearProgressIndicator(color: Color(0xFF10B981)),
        if (_roleView == 'customer') ...[
          Row(
            children: [
              _kpiCard('Total Qty', '${_customerSummary['total_quantity'] ?? 0} $defUnit', const Color(0xFF38BDF8)),
              const SizedBox(width: 6),
              _kpiCard('Bill Value', '₹${_customerSummary['gross_amount'] ?? 0}', const Color(0xFF10B981)),
              const SizedBox(width: 6),
              _kpiCard('Live Syncs', '${_customerSummary['vendor_synced_count'] ?? 0}', const Color(0xFFFBBF24)),
            ],
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFF0D1526), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF1E293B))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('📝 Self-Log Daily Entry (if vendor uses offline)', style: TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(child: TextField(controller: _selfVendorCtrl, style: const TextStyle(color: Colors.white, fontSize: 12), decoration: _dec('Vendor Name'))),
                    const SizedBox(width: 6),
                    SizedBox(width: 85, child: TextField(controller: _selfQtyCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12), decoration: _dec('Qty ($defUnit)'))),
                    const SizedBox(width: 6),
                    SizedBox(width: 75, child: TextField(controller: _selfRateCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12), decoration: _dec('Rate ₹'))),
                  ],
                ),
                const SizedBox(height: 8),
                ElevatedButton(onPressed: _saveSelfEntry, style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black), child: const Text('+ Add to My Account', style: TextStyle(fontWeight: FontWeight.w900))),
              ],
            ),
          ),
          const SizedBox(height: 10),
          if (_customerEntries.isEmpty)
            Padding(
              padding: const EdgeInsets.all(18),
              child: Text('No $icon entries yet this month. Vendor entries appear here immediately!', textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
            )
          else
            ..._customerEntries.map((e) {
              final hasRate = e['rate_per_unit'] != null && (num.tryParse('${e['rate_per_unit']}') ?? 0) > 0;
              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(11),
                decoration: BoxDecoration(color: const Color(0xFF0D1526), borderRadius: BorderRadius.circular(12), border: Border.all(color: e['source'] == 'vendor_live' ? const Color(0x5510B981) : const Color(0xFF1E293B))),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('$icon ${'${e['entry_date']}'.substring(0, 10)} · ${'${e['session']}'.toUpperCase()}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12.5)),
                        Text(
                          e['source'] == 'vendor_live'
                              ? '⚡ Live from ${e['vendor_name'] ?? e['vendor_phone']} · ${e['quantity']} ${e['unit_label'] ?? defUnit}'
                              : '📝 Self · ${e['quantity']} ${e['unit_label'] ?? defUnit}',
                          style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                        ),
                      ],
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(hasRate ? '₹${e['amount']}' : 'Pending', style: TextStyle(color: hasRate ? const Color(0xFF34D399) : const Color(0xFFFBBF24), fontWeight: FontWeight.w900, fontSize: 13)),
                        Text(hasRate ? '@ ₹${e['rate_per_unit']}/$defUnit' : 'Rate later', style: const TextStyle(color: Color(0xFF64748B), fontSize: 10)),
                      ],
                    ),
                  ],
                ),
              );
            }),
        ] else ...[
          Row(
            children: [
              _kpiCard('Members', '${_vendorSummary['party_count'] ?? 0}', const Color(0xFF38BDF8)),
              const SizedBox(width: 6),
              _kpiCard('Total Qty', '${_vendorSummary['total_quantity'] ?? 0}', const Color(0xFF10B981)),
              const SizedBox(width: 6),
              _kpiCard('Balance', '₹${_vendorSummary['balance_amount'] ?? 0}', const Color(0xFFFBBF24)),
            ],
          ),
          if (_vendorStatus.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(_vendorStatus, style: const TextStyle(color: Color(0xFF34D399), fontSize: 11.5, fontWeight: FontWeight.bold)),
          ],
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFF0D1526), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF1E293B))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('1️⃣ Daily Quantity Entry (Instant Live Sync)', style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w900)),
                const SizedBox(height: 8),
                if (_vendorParties.isNotEmpty)
                  DropdownButtonFormField<String>(
                    initialValue: _selectedPartyId,
                    dropdownColor: const Color(0xFF0F172A),
                    style: const TextStyle(color: Colors.white, fontSize: 12.5),
                    decoration: _dec('Select Member'),
                    items: _vendorParties.map((p) => DropdownMenuItem(value: '${p['id']}', child: Text('${p['party_name']}${('${p['party_phone'] ?? ''}').isNotEmpty ? ' (+91 ${p['party_phone']})' : ' (Offline)'}'))).toList(),
                    onChanged: (v) => setState(() => _selectedPartyId = v),
                  )
                else
                  const Text('Add a member / customer below first.', style: TextStyle(color: Color(0xFFFBBF24), fontSize: 11.5)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    SizedBox(
                      width: 110,
                      child: DropdownButtonFormField<String>(
                        initialValue: _entrySession,
                        dropdownColor: const Color(0xFF0F172A),
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        decoration: _dec('Session'),
                        items: const [
                          DropdownMenuItem(value: 'morning', child: Text('Morning')),
                          DropdownMenuItem(value: 'evening', child: Text('Evening')),
                        ],
                        onChanged: (v) => setState(() => _entrySession = v ?? 'morning'),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(child: TextField(controller: _entryQtyCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _dec('Qty ($defUnit)'))),
                    const SizedBox(width: 6),
                    Expanded(child: TextField(controller: _entryRateCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _dec('Rate ₹ (opt)'))),
                  ],
                ),
                const SizedBox(height: 8),
                ElevatedButton(onPressed: _recordEntry, style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black), child: const Text('⚡ Save Entry & Sync Now', style: TextStyle(fontWeight: FontWeight.w900))),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFF0D1526), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF1E293B))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('2️⃣ Set Daily Rate & Calculate All Bills', style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w900)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        initialValue: _rateSession,
                        dropdownColor: const Color(0xFF0F172A),
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        decoration: _dec('Session'),
                        items: const [
                          DropdownMenuItem(value: 'all', child: Text('Both M & E')),
                          DropdownMenuItem(value: 'morning', child: Text('Morning')),
                          DropdownMenuItem(value: 'evening', child: Text('Evening')),
                        ],
                        onChanged: (v) => setState(() => _rateSession = v ?? 'all'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(child: TextField(controller: _rateAmtCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _dec('Rate ₹ / $defUnit'))),
                  ],
                ),
                const SizedBox(height: 8),
                ElevatedButton(onPressed: _applyDailyRate, style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF38BDF8), foregroundColor: Colors.black), child: const Text('📊 Apply Rate & Calculate Bills', style: TextStyle(fontWeight: FontWeight.w900))),
              ],
            ),
          ),
          const SizedBox(height: 10),
          ExpansionTile(
            collapsedIconColor: const Color(0xFF34D399),
            iconColor: const Color(0xFF34D399),
            title: const Text('➕ Add App / Non-App Member', style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
            children: [
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: _partyRole,
                            dropdownColor: const Color(0xFF0F172A),
                            style: const TextStyle(color: Colors.white, fontSize: 12),
                            decoration: _dec('Role'),
                            items: const [
                              DropdownMenuItem(value: 'collector', child: Text('Collect From (Pay)')),
                              DropdownMenuItem(value: 'seller', child: Text('Supply To (Bill)')),
                            ],
                            onChanged: (v) => setState(() => _partyRole = v ?? 'collector'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        SizedBox(width: 90, child: TextField(controller: _partyUnitCtrl, style: const TextStyle(color: Colors.white, fontSize: 12), decoration: _dec('Unit'))),
                      ],
                    ),
                    const SizedBox(height: 6),
                    TextField(controller: _partyNameCtrl, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _dec('Person / Farm Name *')),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        Expanded(child: TextField(controller: _partyPhoneCtrl, keyboardType: TextInputType.phone, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _dec('10-digit Mobile (opt)'))),
                        const SizedBox(width: 6),
                        SizedBox(width: 105, child: TextField(controller: _partyDefRateCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _dec('Def Rate (opt)'))),
                      ],
                    ),
                    const SizedBox(height: 8),
                    SizedBox(width: double.infinity, child: ElevatedButton(onPressed: _saveParty, style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black), child: const Text('Save Member', style: TextStyle(fontWeight: FontWeight.w900)))),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          const Text('🧾 Separate Bills Per Person', style: TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w900)),
          const SizedBox(height: 6),
          ..._vendorParties.map((p) {
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(color: const Color(0xFF0D1526), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFF1E293B))),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('$icon ${p['party_name']}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13)),
                        Text('${p['total_quantity']} ${p['unit_label']} · Gross ₹${p['gross_amount']} · Bal ₹${p['balance_amount']}', style: const TextStyle(color: Color(0xFF34D399), fontSize: 11.5, fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                  TextButton(onPressed: () => _showPartyBillSheet(p), child: const Text('Bill / PDF', style: TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w800))),
                ],
              ),
            );
          }),
        ],
      ],
    );
  }
}
