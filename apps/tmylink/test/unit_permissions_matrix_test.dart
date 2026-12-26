// Ma trận quyền của app (CN5): mọi nút trên văn bản × năm vai trò × mọi kiểu phân công, đối chiếu thẳng với `docs/api/quyen.json`.
// Điều kiện và ràng buộc mục 3a của `dong-bo.md` viết lại ở đây, không gọi mã của app. Tệp quyền đổi mà app chưa theo thì test đỏ.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';
import 'package:tmylink/src/services/unit_repository.dart';

const _a = 'bp-a';
const _b = 'bp-b';

const _people = [
  UnitPerson(id: 'ct', name: 'Chủ tịch', role: UnitRole.leader),
  UnitPerson(id: 'pa', name: 'Phó phụ trách A', role: UnitRole.leader, oversees: [_a]),
  UnitPerson(id: 'pb', name: 'Phó phụ trách B', role: UnitRole.leader, oversees: [_b]),
  UnitPerson(id: 'tba', name: 'Trưởng A', role: UnitRole.deptHead, dept: _a),
  UnitPerson(id: 'tbb', name: 'Trưởng B', role: UnitRole.deptHead, dept: _b),
  UnitPerson(id: 'vt', name: 'Văn thư', role: UnitRole.clerk, dept: _a),
  UnitPerson(id: 'a1', name: 'Công chức A1', role: UnitRole.officer, dept: _a),
  UnitPerson(id: 'a2', name: 'Công chức A2', role: UnitRole.officer, dept: _a),
  UnitPerson(id: 'b1', name: 'Công chức B1', role: UnitRole.officer, dept: _b),
  UnitPerson(id: 'qt', name: 'Quản trị', role: UnitRole.admin),
];

/// Điều kiện của `quyen.json` đúng cho người [n] trên văn bản [d], theo câu mô tả ở `dieu_kien`.
Set<String> _truth(UnitPerson n, Map<String, Object?> d, {String? uploader, int ageHours = 1}) {
  final lead = d['bo_phan_chu_tri'];
  final support = d['bo_phan_phoi_hop']! as List<String>;
  final people = d['nguoi_phoi_hop']! as List<String>;
  final handles = d['nguoi_chu_tri'] == n.id || people.contains(n.id);
  return {
    'moi',
    if (n.role == UnitRole.leader &&
        (n.oversees.isEmpty ||
            n.oversees.contains(lead) ||
            support.any(n.oversees.contains) ||
            d['lanh_dao_chi_dao'] == n.id))
      'lanh_dao_pham_vi',
    if (n.dept != null && (lead == n.dept || support.contains(n.dept))) 'bo_phan',
    if (handles || (d['chia_se']! as List<String>).contains(n.id)) 'lien_quan',
    if (handles) 'xu_ly',
    if (d['nguoi_chu_tri'] == n.id) 'chu_tri',
    if (uploader == n.id && ageHours < 24) 'nguoi_tai_len',
  };
}

/// Việc của cả văn bản (mục 3a).
bool _whole(UnitPerson n, Object? lead) => switch (n.role) {
  UnitRole.leader => n.oversees.isEmpty || n.oversees.contains(lead),
  UnitRole.deptHead => lead == n.dept,
  _ => true,
};

const _wholeActions = {
  'hoan_thanh',
  'mo_lai',
  'huy_viec',
  'doi_han',
  'de_nghi_gia_han',
  'duyet_gia_han',
  'xoa_van_ban',
};

/// Lệnh chỉ nhận khi văn bản đang làm.
const _openOnly = {
  'giao_viec',
  'phan_phoi',
  'phan_cong_trong_bo_phan',
  'cap_nhat_tien_do',
  'hoan_thanh',
  'huy_viec',
  'doi_han',
  'de_nghi_gia_han',
  'duyet_gia_han',
  'don_doc',
};

void main() {
  final rights = jsonDecode(File('../../docs/api/quyen.json').readAsStringSync()) as Map<String, dynamic>;
  final actions = rights['hanh_dong'] as Map<String, dynamic>;
  final views = rights['xem'] as Map<String, dynamic>;

  bool allowed(Map<String, dynamic> table, UnitPerson n, Set<String> truth) =>
      ((table[n.role.code] as List?) ?? const []).any(truth.contains);
  bool can(String action, UnitPerson n, Set<String> truth) =>
      allowed((actions[action] as Map<String, dynamic>)['cho_phep'] as Map<String, dynamic>, n, truth);

  final docs = <Map<String, Object?>>[
    for (final lead in [null, _a, _b])
      for (final support in const [
        <String>[],
        [_a],
        [_b],
      ])
        for (final leadPerson in [null, 'a1', 'b1'])
          for (final (people, shared) in const [
            (<String>[], <String>[]),
            (['a2'], <String>[]),
            (<String>[], ['a2', 'tbb']),
          ])
            for (final director in [null, 'pa'])
              for (final state in ['moi', 'dang_xu_ly', 'hoan_thanh', 'huy'])
                {
                  'bo_phan_chu_tri': lead,
                  'bo_phan_phoi_hop': support,
                  'nguoi_chu_tri': leadPerson,
                  'nguoi_phoi_hop': people,
                  'chia_se': shared,
                  'lanh_dao_chi_dao': director,
                  'trang_thai': state,
                  'han_xu_ly': '2026-12-20',
                },
  ];
  UnitDoc doc(Map<String, Object?> d, {bool waiting = false}) => UnitDoc(
    UnitItem(
      kind: 'van_ban',
      id: 'x',
      version: 2,
      data: {
        ...d,
        if (waiting)
          'gia_han': [
            {'id': 'g', 'version': 1, 'nguoi_de_nghi': 'a1', 'han_de_nghi': '2026-12-30', 'trang_thai': 'cho'},
          ],
      },
    ),
  );

  test('mọi nút trên văn bản khớp quyen.json, kể cả nút không được hiện', () {
    expect(docs.length, greaterThan(600));
    final wrong = <String>{};
    for (final d in docs) {
      final open = d['trang_thai'] == 'moi' || d['trang_thai'] == 'dang_xu_ly';
      for (final n in _people) {
        final truth = _truth(n, d);
        for (final waiting in [false, true]) {
          final x = doc(d, waiting: waiting);
          final shown = {...UnitPermissions.of(n, x), if (UnitPermissions.canNudge(n, x)) UnitAction.nudge};
          for (final a in UnitAction.values) {
            final cmd = a.command;
            var want = can(cmd, n, truth) && (open || !_openOnly.contains(cmd));
            if (_wholeActions.contains(cmd)) want = want && _whole(n, d['bo_phan_chu_tri']);
            // Lãnh đạo phụ trách không giành được việc của bộ phận khác (ghi chú `giao_viec`).
            if (a == UnitAction.assign && n.oversees.isNotEmpty && d['bo_phan_chu_tri'] != null) {
              want = want && n.oversees.contains(d['bo_phan_chu_tri']);
            }
            // Từ hoàn thành; từ huỷ chỉ lãnh đạo (ghi chú `mo_lai`).
            if (a == UnitAction.reopen) {
              want = want && !open && (d['trang_thai'] == 'hoan_thanh' || n.role == UnitRole.leader);
            }
            if (a == UnitAction.requestExtension) want = want && !waiting;
            if (a == UnitAction.reviewExtension) want = want && waiting;
            if (shown.contains(a) != want) {
              wrong.add('${n.id} $cmd: app ${shown.contains(a)}, quyen.json $want, ví dụ $d');
            }
          }
        }
      }
    }
    expect(wrong.take(5), isEmpty, reason: '${wrong.length} chỗ lệch');
  });

  test('tệp, lịch sử sửa khớp quyen.json', () {
    final now = DateTime.utc(2026, 12, 2);
    for (final d in docs) {
      final x = doc(d);
      for (final n in _people) {
        final reason = '${n.id} $d';
        expect(UnitPermissions.canAddFile(n, x), can('them_tep', n, _truth(n, d)), reason: 'thêm tệp $reason');
        expect(
          UnitPermissions.canSeeHistory(n, x),
          allowed(views['lich_su'] as Map<String, dynamic>, n, _truth(n, d)),
          reason: 'lịch sử $reason',
        );
        for (final (uploader, age) in [(n.id, 1), (n.id, 25), ('khac', 1)]) {
          expect(
            UnitPermissions.canDeleteFile(
              n,
              x,
              uploader: uploader,
              uploadedAtMs: now.subtract(Duration(hours: age)).millisecondsSinceEpoch,
              now: now,
            ),
            can('xoa_tep', n, _truth(n, d, uploader: uploader, ageHours: age)),
            reason: 'xoá tệp $uploader $age giờ $reason',
          );
        }
      }
    }
  });

  test('tạo văn bản, thùng rác, chọn nhiều theo vai trò; quản trị không có gì', () {
    for (final r in UnitRole.values.where((r) => r != UnitRole.unknown)) {
      bool any(String action) =>
          (((actions[action] as Map)['cho_phep'] as Map)[r.code] as List? ?? const []).isNotEmpty;
      expect(UnitPermissions.canCreate(r), any('tao_van_ban'), reason: r.code);
      expect(UnitPermissions.canSeeTrash(r), any('khoi_phuc_van_ban'), reason: r.code);
      final sees = ((views['van_ban'] as Map)[r.code] as List).isNotEmpty;
      expect(UnitPermissions.hasBulk(r), sees, reason: r.code);
    }
    for (final r in UnitRole.values) {
      final known = (rights['vai_tro'] as Map).containsKey(r.code);
      expect(known, r != UnitRole.unknown, reason: 'vai trò app và quyen.json phải trùng nhau: $r');
    }
    expect((rights['vai_tro'] as Map).length, UnitRole.values.length - 1);
  });
}
