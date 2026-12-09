#!/usr/bin/perl
# 一時的な診断（非出荷）。spec に実時間の遅延（page.waitForTimeout(WINDOW_LAG_MS)）を入れる。run.sh が実行の後に戻す。
# 使い方: lag.pl <spec のファイル> <variant>
#   adv-old : 修正前の advanced（09aac784 の複製）。「田」と「中」の入力の間
#   adv-new : 候補の advanced。入力の間、299ms の判定の前、Escape の前、画面の移動の前
#   dd-old  : 修正前の data-display。「次へ」の後の、再取得中の 5 つの判定の前
#   dd-new  : 候補の data-display。同じ 5 つの判定の前（lockedWhileRefreshing の中。0ms と 1199ms の 2 回とも）
# 各置換が 1 か所だけに当たることを確かめ、当たらなければ何も書かずに終了コード 2 で終わる。
use strict; use warnings;
my ($path, $v) = @ARGV;
die "usage: lag.pl <file> <variant>\n" unless defined $v;
my $L = "    await page.waitForTimeout(Number(process.env.WINDOW_LAG_MS))\n";
my $L6 = "      await page.waitForTimeout(Number(process.env.WINDOW_LAG_MS))\n";
my @r;
if ($v eq 'adv-old') {
  @r = (["    await page.waitForTimeout(100)\n    await page.keyboard.type(\"中\")\n", "    await page.waitForTimeout(100)\n$L    await page.keyboard.type(\"中\")\n"]);
} elsif ($v eq 'adv-new') {
  @r = (
    ["    await page.clock.runFor(100)\n    await page.keyboard.type(\"中\")\n", "    await page.clock.runFor(100)\n$L    await page.keyboard.type(\"中\")\n"],
    ["    await page.clock.runFor(299)\n    expect(await calls()).toEqual([])\n", "    await page.clock.runFor(299)\n$L    expect(await calls()).toEqual([])\n"],
    ["    await page.clock.runFor(150)\n    await page.keyboard.press(\"Escape\")\n", "    await page.clock.runFor(150)\n$L    await page.keyboard.press(\"Escape\")\n"],
    ["    await page.clock.runFor(150)\n    await page.goto(\"/#/button\")\n", "    await page.clock.runFor(150)\n$L    await page.goto(\"/#/button\")\n"],
  );
} elsif ($v eq 'dd-old') {
  my @j = (
    "    await expect(s.locator(\"[data-slot=data-table-refreshing]\")).toBeVisible()\n",
    "    await expectLocked(s, true)\n",
    "    await expect(bar.getByRole(\"button\", { name: \"削除\" })).toBeDisabled()\n",
    "    await expect(bar).toContainText(\"更新が終わるまで操作できません\")\n",
  );
  my $c = "    // 選択の解除は、表示中の行に依存しないため押せる\n";
  my $u = "    await expect(bar.getByRole(\"button\", { name: \"選択を解除\" })).toBeEnabled()\n";
  my $click = "    await s.getByRole(\"button\", { name: \"次へ\" }).click()\n";
  @r = ([$click . join("", @j) . $c . $u, $click . join("", map { $L . $_ } @j) . $c . $L . $u]);
} elsif ($v eq 'dd-new') {
  my @j = (
    "      await expect(s.locator(\"[data-slot=data-table-refreshing]\")).toBeVisible()\n",
    "      await expectLocked(s, true)\n",
    "      await expect(bar.getByRole(\"button\", { name: \"削除\" })).toBeDisabled()\n",
    "      await expect(bar).toContainText(\"更新が終わるまで操作できません\")\n",
  );
  my $c = "      // 選択の解除は、表示中の行に依存しないため押せる\n";
  my $u = "      await expect(bar.getByRole(\"button\", { name: \"選択を解除\" })).toBeEnabled()\n";
  my $open = "    const lockedWhileRefreshing = async () => {\n";
  @r = ([$open . join("", @j) . $c . $u, $open . join("", map { $L6 . $_ } @j) . $c . $L6 . $u]);
} else { die "unknown variant $v\n" }
open(my $fh, '<', $path) or die "$path: $!"; local $/; my $src = <$fh>; close $fh;
for my $x (@r) {
  my ($from, $to) = @$x;
  my $n = () = $src =~ /\Q$from\E/g;
  if ($n != 1) { print STDERR "anchor count $n in $path ($v)\n"; exit 2 }
  $src =~ s/\Q$from\E/$to/;
}
open($fh, '>', $path) or die; print $fh $src; close $fh;
print "lag inserted: $v $path\n";
