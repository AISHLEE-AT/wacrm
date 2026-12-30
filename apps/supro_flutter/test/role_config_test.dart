import 'package:flutter_test/flutter_test.dart';
import 'package:supro_flutter/core/role_config.dart';

void main() {
  group('RoleConfig role & admin resolution', () {
    test('Admin phones 9486335870 and 6381029380 resolve directly to SuproRoleMode.admin', () {
      expect(
        RoleConfig.resolveInitialRole(
          savedRoleId: 'student',
          userRole: 'user',
          userCategory: 'Student',
          phone: '9486335870',
        ),
        SuproRoleMode.admin,
      );
      expect(
        RoleConfig.resolveInitialRole(
          savedRoleId: '',
          userRole: '',
          userCategory: '',
          phone: '+916381029380',
        ),
        SuproRoleMode.admin,
      );
    });

    test('Normal student phone 9123596988 stays student and never elevates to admin', () {
      expect(
        RoleConfig.resolveInitialRole(
          savedRoleId: 'student',
          userRole: 'user',
          userCategory: 'Student',
          phone: '9123596988',
        ),
        SuproRoleMode.student,
      );
    });

    test('Parent, educator, counselor roles map accurately', () {
      expect(RoleConfig.resolveInitialRole(savedRoleId: 'parent', phone: '9123596988'), SuproRoleMode.parent);
      expect(RoleConfig.resolveInitialRole(userCategory: 'Teacher', phone: '9123596988'), SuproRoleMode.educator);
      expect(RoleConfig.resolveInitialRole(savedRoleId: 'counselor', phone: '9123596988'), SuproRoleMode.counselor);
    });
  });
}
