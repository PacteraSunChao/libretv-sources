import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/ui/theme.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  test('phone stays phone layout in portrait and landscape', () {
    expect(isPadLayout(const Size(402, 874)), isFalse);
    expect(isPadLayout(const Size(874, 402)), isFalse);
  });

  test('tablet uses pad layout in portrait and landscape', () {
    expect(isPadLayout(const Size(834, 1194)), isTrue);
    expect(isPadLayout(const Size(1194, 834)), isTrue);
    expect(kPlayerControlBottom, greaterThan(kPlayerFooterBottom + 12));
  });
}
