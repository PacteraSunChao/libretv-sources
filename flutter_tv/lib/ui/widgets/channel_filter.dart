import '../../models/live_models.dart';

/// 从主列表派生搜索/分组视图，绝不修改 [channels] 本身。
List<LiveChannel> filterChannels(
  List<LiveChannel> channels, {
  String query = '',
  String? group,
  bool restrictToGroup = false,
}) {
  Iterable<LiveChannel> list = channels;
  if (restrictToGroup && group != null && group.isNotEmpty && group != '全部') {
    list = list.where((c) => c.group == group);
  }
  final q = query.trim().toLowerCase();
  if (q.isNotEmpty) {
    list = list.where(
      (c) =>
          c.name.toLowerCase().contains(q) ||
          (c.group?.toLowerCase().contains(q) ?? false),
    );
  }
  return list.toList(growable: false);
}
