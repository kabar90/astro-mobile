from pathlib import Path

root = Path("astro_mobile")

# Make the empty-cart "Continue shopping" action return to the root store page,
# even if intermediate routes were left on the navigation stack.
cart_path = root / "lib/screens/cart_screen.dart"
cart = cart_path.read_text(encoding="utf-8")
old_cart = "onPressed: () => Navigator.pop(context),\\n                icon: const Icon(Icons.storefront_outlined),"
new_cart = "onPressed: () => Navigator.of(context).popUntil((route) => route.isFirst),\\n                icon: const Icon(Icons.storefront_outlined),"
context_aware_cart = "onPressed: onContinueShopping ??"
if old_cart in cart:
    cart = cart.replace(old_cart, new_cart, 1)
elif new_cart in cart or context_aware_cart in cart:
    # The dedicated cart patch already installed the safe context-aware
    # behavior. Preserve it; do not overwrite its callback with popUntil.
    pass
else:
    raise SystemExit("Could not safely locate a supported empty-cart navigation action.")
cart_path.write_text(cart, encoding="utf-8")

# Load all active bank accounts, let the customer choose one, and persist the
# selected account ID through the dedicated RPC overload.
bank_path = root / "lib/screens/bank_transfer_screen.dart"
s = bank_path.read_text(encoding="utf-8")

old_decl = "  Map<String, dynamic>? _bank;\n"
new_decl = "  List<Map<String, dynamic>> _banks = [];\n  int? _selectedBankId;\n"
if old_decl in s:
    s = s.replace(old_decl, new_decl, 1)
elif "List<Map<String, dynamic>> _banks = [];" not in s:
    raise SystemExit("Bank account state declaration not found.")

old_loader = """  Future<void> _loadBankDetails() async {
    try {
      final data = await _db.from('bank_transfer_settings')
          .select().eq('id', 1).maybeSingle();
      if (!mounted) return;
      setState(() {
        _bank = data;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذر تحميل بيانات الحساب المصرفي';
        _loading = false;
      });
    }
  }
"""
new_loader = """  Future<void> _loadBankDetails() async {
    try {
      final data = await _db.from('bank_transfer_accounts')
          .select()
          .eq('is_active', true)
          .order('sort_order')
          .order('id');
      if (!mounted) return;
      final accounts = List<Map<String, dynamic>>.from(data);
      setState(() {
        _banks = accounts;
        _selectedBankId = accounts.isNotEmpty
            ? int.tryParse(accounts.first['id'].toString())
            : null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذر تحميل الحسابات المصرفية: $e';
        _loading = false;
      });
    }
  }

  Map<String, dynamic>? get _selectedBank {
    for (final account in _banks) {
      if (account['id'].toString() == _selectedBankId?.toString()) {
        return account;
      }
    }
    return null;
  }
"""
if old_loader in s:
    s = s.replace(old_loader, new_loader, 1)
elif "Map<String, dynamic>? get _selectedBank" not in s:
    raise SystemExit("Could not safely locate the bank-account loader.")

old_check = """    if (_bank == null ||
        (_bank!['account_number']?.toString().trim().isEmpty ?? true)) {
      _showMessage('بيانات الحساب المصرفي غير مكتملة. يرجى التواصل مع المتجر.');
      return;
    }
"""
new_check = """    final selectedBank = _selectedBank;
    if (selectedBank == null ||
        ((selectedBank['account_number']?.toString().trim().isEmpty ?? true) &&
         (selectedBank['iban']?.toString().trim().isEmpty ?? true))) {
      _showMessage('يرجى اختيار حساب مصرفي متاح أو التواصل مع المتجر.');
      return;
    }
"""
if old_check in s:
    s = s.replace(old_check, new_check, 1)
elif "final selectedBank = _selectedBank;" not in s:
    raise SystemExit("Could not safely locate transfer account validation.")

rpc_anchor = "        'p_receipt_path': receiptPath,\n      });"
rpc_new = "        'p_receipt_path': receiptPath,\n        'p_bank_account_id': _selectedBankId,\n      });"
if rpc_anchor in s:
    s = s.replace(rpc_anchor, rpc_new, 1)
elif "'p_bank_account_id': _selectedBankId" not in s:
    raise SystemExit("Could not add selected bank account ID to order RPC.")

old_build = """  Widget build(BuildContext context) {
    final bank = _bank ?? {};
    return Scaffold("""
new_build = """  Widget build(BuildContext context) {
    return Scaffold("""
if old_build in s:
    s = s.replace(old_build, new_build, 1)
elif "final bank = _bank ?? {};" in s:
    raise SystemExit("Unexpected bank screen build structure.")

old_rows = """                    _accountRow('اسم المصرف', bank['bank_name']?.toString()),
                    _accountRow('اسم صاحب الحساب',
                        bank['account_holder']?.toString()),
                    _accountRow('الفرع', bank['branch_name']?.toString()),
                    _accountRow('رقم الحساب العادي',
                        bank['account_number']?.toString()),
                    _accountRow('رقم الحساب الدولي IBAN',
                        bank['iban']?.toString()),
                    _accountRow('تفاصيل وتعليمات التحويل',
                        bank['account_details']?.toString()),
"""
new_rows = """                    if (_banks.isEmpty)
                      const Padding(
                        padding: EdgeInsets.all(14),
                        child: Text(
                          'لا توجد حسابات مصرفية متاحة حالياً. يرجى التواصل مع المتجر.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Colors.red, fontWeight: FontWeight.w700),
                        ),
                      )
                    else
                      ..._banks.map((account) {
                        final accountId = int.tryParse(account['id'].toString()) ?? -1;
                        final selected = accountId == _selectedBankId;
                        return Container(
                          margin: const EdgeInsets.only(bottom: 14),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: selected ? const Color(0xFFEAF4FF) : Colors.white,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: selected ? astroBlue : const Color(0xFFE1EAF5),
                              width: selected ? 1.5 : 1,
                            ),
                          ),
                          child: Column(
                            children: [
                              RadioListTile<int>(
                                value: accountId,
                                groupValue: _selectedBankId,
                                onChanged: _sending
                                    ? null
                                    : (value) => setState(() => _selectedBankId = value),
                                contentPadding: EdgeInsets.zero,
                                title: Text(
                                  account['bank_name']?.toString() ?? 'مصرف',
                                  style: const TextStyle(fontWeight: FontWeight.bold),
                                ),
                                subtitle: Text(
                                  'صاحب الحساب: ${account['account_holder'] ?? '—'}',
                                ),
                              ),
                              if (selected) ...[
                                _accountRow('اسم المصرف', account['bank_name']?.toString()),
                                _accountRow('اسم صاحب الحساب', account['account_holder']?.toString()),
                                _accountRow('الفرع', account['branch_name']?.toString()),
                                _accountRow('رقم الحساب العادي', account['account_number']?.toString()),
                                _accountRow('رقم الحساب الدولي IBAN', account['iban']?.toString()),
                                _accountRow('تفاصيل وتعليمات التحويل', account['account_details']?.toString()),
                              ],
                            ],
                          ),
                        );
                      }),
"""
if old_rows in s:
    s = s.replace(old_rows, new_rows, 1)
elif "RadioListTile<int>(" not in s:
    raise SystemExit("Could not safely replace the single-bank account display.")

if "_bank" in s:
    # Ensure no stale legacy state references remain.
    for marker in ["_bank == null", "_bank!['", "final bank = _bank"]:
        if marker in s:
            raise SystemExit("Legacy single-bank reference remains: " + marker)

bank_path.write_text(s, encoding="utf-8")

# Static assertions for the new data flow and navigation behavior.
cart_check = cart_path.read_text(encoding="utf-8")
bank_check = bank_path.read_text(encoding="utf-8")
required = [
    "from('bank_transfer_accounts')",
    "_selectedBankId",
    "'p_bank_account_id': _selectedBankId",
    "RadioListTile<int>(",
]
for item in required:
    if item not in bank_check:
        raise SystemExit("Bank-account patch verification failed: " + item)
if "popUntil((route) => route.isFirst)" not in cart_check:
    raise SystemExit("Empty-cart root navigation patch verification failed.")

print("Verified: empty-cart navigation returns to the root store page.")
print("Verified: customer can select an active bank account and the order stores its selected account ID.")
