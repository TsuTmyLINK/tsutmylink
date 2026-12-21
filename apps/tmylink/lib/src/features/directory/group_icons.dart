// ignore: deprecated_member_use
import 'package:flutter/material.dart';

/// Tên biểu tượng trong gói cấu hình (`docs/GOI_CAU_HINH.md`) ⇒ biểu tượng Material. Tên lạ ⇒ thư mục.
IconData groupIcon(String name) => switch (name) {
  'local_hospital' => Icons.local_hospital_outlined,
  'gavel' => Icons.gavel_outlined,
  'apartment' => Icons.apartment_outlined,
  'fact_check' => Icons.fact_check_outlined,
  'key' => Icons.key_outlined,
  'account_balance' => Icons.account_balance_outlined,
  'agriculture' => Icons.agriculture_outlined,
  'school' => Icons.school_outlined,
  'payments' => Icons.payments_outlined,
  'badge' => Icons.badge_outlined,
  'public' => Icons.public_outlined,
  'shield' => Icons.shield_outlined,
  'description' => Icons.description_outlined,
  'groups' => Icons.groups_outlined,
  'home_work' => Icons.home_work_outlined,
  'map' => Icons.map_outlined,
  _ => Icons.folder_outlined,
};
