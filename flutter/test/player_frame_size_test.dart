import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/ui/theme.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  const aspect = 16 / 9;

  test('竖屏按安全区宽度计算高度', () {
    const phones = <Size>[
      Size(375, 667),
      Size(390, 844),
      Size(402, 874),
      Size(430, 932),
    ];
    for (final safe in phones) {
      final frame = playerFrameSize(safeSize: safe, aspectRatio: aspect);
      expect(frame.width, safe.width);
      expect(frame.height, closeTo(safe.width / aspect, 0.001));
      expect(frame.height, lessThanOrEqualTo(safe.height));
    }
  });

  test('横屏按安全区高度计算宽度', () {
    const phones = <Size>[
      Size(667, 375),
      Size(844, 390),
      Size(874, 402),
      Size(932, 430),
    ];
    for (final safe in phones) {
      final frame = playerFrameSize(safeSize: safe, aspectRatio: aspect);
      expect(frame.height, safe.height);
      expect(frame.width, closeTo(safe.height * aspect, 0.001));
      expect(frame.width, lessThanOrEqualTo(safe.width));
    }
  });

  test('横屏宽度超出安全区时按宽度回退，比例不变', () {
    const safe = Size(700, 402);
    final frame = playerFrameSize(safeSize: safe, aspectRatio: aspect);
    expect(frame.width, safe.width);
    expect(frame.height, closeTo(safe.width / aspect, 0.001));
    expect(frame.width / frame.height, closeTo(aspect, 0.001));
  });
}
