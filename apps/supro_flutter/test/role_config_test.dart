import 'package:flutter_test/flutter_test.dart';
import 'package:supro_flutter/core/role_config.dart';

void main() {
  test('RoleConfig maps student and legacy categories cleanly to education flagship', () {
    final student = RoleConfig.fromString('student');
    expect(student, SuproRoleMode.student);
    final studentExp = RoleConfig.getExperience(student);
    expect(studentExp.heroRoute, '/teacho');
    expect(studentExp.secondaryRoute, '/testo');

    // Scrapped non-educational roles fall back safely to student
    final legacyFarmer = RoleConfig.fromString('farmer');
    expect(legacyFarmer, SuproRoleMode.student);
  });

  test('RoleConfig resolves parent, educator, and counselor roles accurately', () {
    expect(
      RoleConfig.resolveInitialRole(userRole: 'parent'),
      SuproRoleMode.parent,
    );
    expect(
      RoleConfig.resolveInitialRole(userCategory: 'Teacher'),
      SuproRoleMode.educator,
    );
    expect(
      RoleConfig.resolveInitialRole(userRole: 'counselor'),
      SuproRoleMode.counselor,
    );
    expect(
      RoleConfig.resolveInitialRole(savedRoleId: 'admissions'),
      SuproRoleMode.counselor,
    );
  });

  test('RoleConfig keeps focused education module order only', () {
    for (final mode in SuproRoleMode.values) {
      final exp = RoleConfig.getExperience(mode);
      expect(exp.moduleIds, isNotEmpty);
      expect(exp.moduleIds.contains('agro'), isFalse);
      expect(exp.moduleIds.contains('rideo'), isFalse);
    }
  });
}
