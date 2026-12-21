#!/usr/bin/perl
# 同じリポジトリの worktree の間で共有する排他ロックを取ってから、コマンドを実行する。
#
# 使い方: lock.pl <ロックのファイル> <待機の上限（秒）> <記録のファイル> -- <コマンド> [引数...]
#
# 方式:
#   - ロックはカーネルの flock(2)（LOCK_EX）。ロックを持つのは、このプロセスが開いたファイルの記述子である。
#     プロセスが終わると（正常終了、異常終了、kill -9 を含む）、カーネルがロックを解放する。
#     そのため、古いロックを消す処理、PID の再利用の判定、他人のロックを誤って消すことは起きない。
#   - ロックのファイル自体は消さない（消すと、別のプロセスが同じパスに新しいファイルを作り、二重に取得できる）。
#   - 所有者の情報（この lock.pl の PID、コマンドの PID とプロセスグループ、取得した時刻、ホスト、worktree、コマンド）は、
#     コマンドを始めた後に <ロックのファイル>.owner に書く。診断のための情報で、ロックの判定には使わない。
#   - コマンドは子プロセスで、別のプロセスグループとして実行する。ロックの記述子は子プロセス（npm、Playwright、Vite）にも
#     引き継ぐ（close-on-exec を外す）。このプロセスが kill -9 で終わっても、検品のプロセスが 1 つでも残っている間は
#     ロックが解放されない（ロックを持つ記述子を、残ったプロセスも開いているため）。
#   - INT、TERM、HUP を受け取ったら、子のプロセスグループ全体に同じシグナルを送る。
#   - 子が終わった後、同じプロセスグループに残ったプロセス（終了していない Vite など）に TERM を送り、最大 30 秒待つ。
#     残っていれば KILL を送る。グループのプロセスがなくなってから解放する。
#   - 端末の Ctrl+C（INT）は、このプロセスが受け取り、子のプロセスグループへ送る（子は別のグループのため直接は受け取らない）。
#   - 待機の上限を超えたら、コマンドを実行せずに終了コード 75（EX_TEMPFAIL）で終わる。
#   - 協調的なロックである。このスクリプトを使わない検品（直接の npx playwright test など）は止められない。
#
# 待つ順序（到着順。2026-12-14 に追加）:
#   - flock(2) は待つ順序を決めない。以前は、待つすべてのプロセスが 2 秒ごとに取得を試み、空いた瞬間に試したものが取った
#     （2026-12-14 11:41Z に 11 個が待ち、1 つは 2 時間 22 分待つ間に、後から来たものが先に取った）。
#   - 待つ間は、<ロックのファイル>.queue/ に番号の札（t-<12 桁の番号>）を置き、札のファイルを flock(2)（LOCK_EX）で持つ。
#     番号は <ロックのファイル>.queue/counter を flock で排他して 1 ずつ増やす。counter の flock を持つのは、札を作る間
#     （数ミリ秒）だけである。counter の flock は待機の上限の中でだけ待ち、1 秒以上待ったら記録の行
#     （lock ticket counter busy）を書き、その後は 30 秒ごとに書く。上限を超えたら終了コード 75 で終わる（PR #89 のレビューの
#     L-2）。同時に起動した lock.pl が札を作る間の 1 秒未満の待ちは記録しない（PR #99 のレビューの nit）。札は、flock を持った一時ファイルを
#     link(2) で番号の名前に付けて作る（ほかのプロセスが、flock のない札を見ることはない。同じ名前があれば番号を進める）。
#   - ロックの取得を試みるのは、自分より小さい番号の生きている札がない（先頭の）プロセスだけである。先頭は 0.2 秒ごと、
#     それ以外は 1 秒ごとに確かめる。取得したら、自分の札を消す。
#   - 札の持ち主が終わると（kill -9 を含む）、カーネルが札の flock を解放する。後ろのプロセスは、flock を取れた札を
#     終わったものとして消す。PID は使わない。
#   - 先頭のプロセスが生きているのに取得しない（停止している）場合：先頭でないプロセスは、ロックが空いているかを
#     1 秒ごとに確かめ（取れたらすぐに解放する）、空きが FLOW_VERIFY_LOCK_HEAD_GRACE 秒（既定 60）続いたら、
#     前の札を飛ばして取得する。
#   - 停止した先頭の後ろでは、到着順を保たない。後ろのプロセスは、それぞれの 1 秒ごとの確認で空いている時間を数え、
#     最初に猶予に達したものが取る（PR #89 のレビューの L-1：猶予 1 秒、到着の差 0〜0.99 秒で、後から来たものが
#     16 回中 7 回、先に取った）。停止した先頭の札が残る間は、その後の受け渡しのたびに、また猶予の時間だけ待つ。
#   - 排他は、以前と同じく <ロックのファイル> の flock(2) だけで決まる。札は、待つ順序だけを決める。そのため、札を
#     知らない以前の版の lock.pl（main を merge する前の worktree）と同時に使っても、2 つが同時に持つことはない。
#     以前の版は札を見ずに 2 秒ごとに試すため、札の順序より先に取ることはある。
#   - 逆に、以前の版で待つプロセスは、ロックが空いてから新しい版の先頭が試すまで（0.2 秒以内）の間に、以前の版の
#     2 秒ごとの試みが来た場合だけ取る。そのため、後から来た新しい版のプロセスにも先を越される（PR #89 のレビューの
#     M-1：以前の版の 1 つが先に待ち、新しい版の 8 つが後から待った実験で、以前の版は 10 回中 8 回で最後に取り、
#     新しい版が待っていた受け渡し 75 回のうち 2 回（約 3%）だけ取った）。長く持つ検品が続き、新しい版のプロセスが
#     待ち続ける間は、以前の版は待機の上限（full-pair.sh と full-run-ci.sh では 10800 秒）で終わり得る。共有のロックは、
#     main を merge した worktree の lock.pl か、main の版の lock.pl で取る。
#   - 待つ間に INT、TERM、HUP を受け取ったら、札を消し、同じシグナルで終わる（既定の処理に戻して自分に送り直す）。
#     呼び出したシェルは 128 + シグナル番号を報告し、bash の script の中で呼んだ場合も、script は次のコマンドへ進まずに
#     止まる（PR #89 のレビューの L-3。以前は 128 + シグナル番号の終了コードで終わり、script は次のコマンドへ進んだ）。
#
# 持つ時間:
#   - lock.pl に持つ時間の上限はない。持ち主は、コマンドが終わるまで（残ったプロセスを終わらせるまで）ロックを持つ。
#     待つプロセスが持ち主を止めることはない（FLOW_VERIFY_LOCK_HEAD_GRACE は、ロックが空いている間だけを数える）。
#     途中でプロセスグループを終わらせると、ブラウザ、サーバー、途中の証跡が残り得るため、上限は設けない。
#   - 作業者（worker）の検品の session は、1 回に持つ時間を 30 分未満にする（運用の規則。lock.pl は強制しない）。
#     長い検品は、30 分未満の session に分け、session ごとに取得する。到着順のため、待つ時間は前の持ち主と前の札の
#     持つ時間の合計になる。
#   - この規則は、scripts/verify/full-pair.sh（2 回の全件の実行の全体で 1 回持つ）と scripts/verify/full-run-ci.sh
#     （1 回の全件の実行の全体で持つ）には当てはまらない。どちらも、30 分より長く持つことがある。
#   - 待つプロセスは、30 秒ごとに記録のファイルへ次の行を書く（最初の行は待ち始めた時点）:
#       lock waiting <待った秒>s; ticket <札の番号>, <前の生きている札の数> ahead; held by: pid=<持ち主の lock.pl の PID>
#       group=<コマンドの PID とプロセスグループ> started=<取得した時刻> host=<ホスト> worktree=<worktree> command=<コマンド>
#     held by は <ロックのファイル>.owner の内容である。コマンドは別のプロセスグループで動き、持ち主の lock.pl が
#     kill -9 で終わっても、グループのプロセスが残る間はロックを持つ（PR #89 のレビューの L-4）。長く持っているのか
#     止まっているのかは、group のプロセスの状態（ps -g <group>）と、started からの経過で見分ける。
use strict;
use warnings;
use Fcntl qw(:flock O_RDWR O_RDONLY O_CREAT O_EXCL F_GETFD F_SETFD FD_CLOEXEC);
use POSIX qw(strftime :sys_wait_h);
use Errno qw(EEXIST ENOENT);
use Time::HiRes qw(time sleep);

my ($lockfile, $timeout, $events, $sep, @cmd) = @ARGV;
die "usage: lock.pl <lockfile> <timeout-seconds> <events-file> -- <command...>\n"
  unless defined $sep && $sep eq '--' && @cmd && $timeout =~ /^\d+$/;

sub stamp { strftime('%Y-%m-%d %H:%M:%S', localtime) }
sub event {
  my ($msg) = @_;
  open(my $e, '>>', $events) or return;
  print $e stamp() . " $msg\n";
  close $e;
}
sub owner_text {
  my $f = "$lockfile.owner";
  open(my $o, '<', $f) or return '(owner unknown)';
  local $/;
  my $t = <$o> // '';
  close $o;
  $t =~ s/\n/ /g;
  return $t;
}

my $worktree = `git rev-parse --show-toplevel 2>/dev/null`;
chomp $worktree;
my $host = `hostname`;
chomp $host;
my $grace = $ENV{FLOW_VERIFY_LOCK_HEAD_GRACE} // 60;
die "FLOW_VERIFY_LOCK_HEAD_GRACE must be a number of seconds\n" unless $grace =~ /^\d+(?:\.\d+)?$/;

sysopen(my $fh, $lockfile, O_RDWR | O_CREAT, 0644) or die "cannot open $lockfile: $!\n";
my $start = time;

# 札：持ち主が flock(2) で持つファイル。flock を取れる札は、持ち主が終わったもの
my $queue = "$lockfile.queue";
my ($ticket, $ticket_fh, $ticket_path);
sub ticket_name { sprintf('t-%012d', $_[0]) }
# flock を取れたら（持ち主がいない）真。取れた札・一時ファイルは消す
sub reap {
  my ($path) = @_;
  open(my $t, '<', $path) or return $! == ENOENT;
  return 0 unless flock($t, LOCK_EX | LOCK_NB);
  unlink $path;
  close $t;
  return 1;
}
sub take_ticket {
  mkdir $queue, 0755 or $! == EEXIST or die "cannot create $queue: $!\n";
  sysopen(my $c, "$queue/counter", O_RDWR | O_CREAT, 0644) or die "cannot open $queue/counter: $!\n";
  # ほかの lock.pl が counter の flock を持つのは、札を作る数ミリ秒だけである。そのプロセスが止まった場合に備え、
  # 待機の上限を当て、1 秒以上待ったら記録し、その後は 30 秒ごとに記録する（同時に起動した lock.pl の間の、札を作る数ミリ秒の
  # 待ちは記録しない）
  my $next_note = 1;
  until (flock($c, LOCK_EX | LOCK_NB)) {
    my $waited = time - $start;
    if ($waited >= $timeout) {
      event("lock timeout after ${timeout}s waiting for the ticket counter $queue/counter");
      print STDERR "lock.pl: timed out after ${timeout}s waiting for the ticket counter $queue/counter\n";
      exit 75;
    }
    if ($waited >= $next_note) {
      event(sprintf('lock ticket counter busy %ds: %s/counter is locked by another lock.pl', $waited, $queue));
      $next_note = $waited + 30;
    }
    sleep 0.05;
  }
  # 一時ファイルの作成と flock、ほかのプロセスの一時ファイルの片付けは、どちらも counter の flock の中で行う
  # （作成から flock までの間に、ほかのプロセスが flock のない一時ファイルとして消すことがない）
  my $tmp = sprintf('%s/tmp-%d-%06d', $queue, $$, int(rand(1_000_000)));
  sysopen(my $t, $tmp, O_RDWR | O_CREAT | O_EXCL, 0644) or die "cannot create $tmp: $!\n";
  flock($t, LOCK_EX | LOCK_NB) or die "cannot lock $tmp: $!\n";
  printf $t "pid=%d started=%s host=%s worktree=%s command=%s\n", $$, stamp(), $host, $worktree, join(' ', @cmd);
  $t->flush;
  my $n = <$c> // 0;
  $n = 0 unless $n =~ /^\d+$/;
  opendir(my $d, $queue) or die "cannot read $queue: $!\n";
  for my $name (readdir $d) {
    if ($name =~ /^t-(\d+)$/) { $n = $1 if $1 > $n }
    elsif ($name =~ /^tmp-/ && "$queue/$name" ne $tmp) { reap("$queue/$name") }
  }
  closedir $d;
  $n++;
  $n++ until link($tmp, "$queue/" . ticket_name($n)) || $! != EEXIST;
  die "cannot link ticket $n in $queue: $!\n" unless -e "$queue/" . ticket_name($n) && (stat _)[1] == (stat $t)[1];
  unlink $tmp;
  seek($c, 0, 0);
  truncate($c, 0);
  print $c "$n\n";
  close $c;
  ($ticket, $ticket_fh, $ticket_path) = ($n, $t, "$queue/" . ticket_name($n));
}
# 自分より前の生きている札の数（終わった札は消す）
sub ahead {
  opendir(my $d, $queue) or return 0;
  my @before = sort { $a <=> $b } grep { $_ < $ticket } map { /^t-(\d+)$/ ? $1 : () } readdir $d;
  closedir $d;
  return scalar grep { !reap("$queue/" . ticket_name($_)) } @before;
}
sub drop_ticket {
  return unless defined $ticket_fh;
  unlink $ticket_path;
  close $ticket_fh;
  undef $ticket_fh;
}

take_ticket();
for my $sig (qw(INT TERM HUP)) {
  $SIG{$sig} = sub {
    drop_ticket();
    event(sprintf('lock wait interrupted by %s (ticket %d)', $sig, $ticket));
    # 同じシグナルで終わる。呼び出したシェルは 128 + シグナル番号を報告し、シェルの script も（終了コードではなく
    # シグナルで子が終わったため）止まる
    $SIG{$sig} = 'DEFAULT';
    kill $sig => $$;
    exit 128 + { INT => 2, TERM => 15, HUP => 1 }->{$sig};
  };
}
my $last_note = 0;
my $free_since;
my $skipped = 0;
while (1) {
  my $n = ahead();
  if ($n == 0) {
    last if flock($fh, LOCK_EX | LOCK_NB);
    undef $free_since;
  } elsif (flock($fh, LOCK_EX | LOCK_NB)) {
    # 前に生きている札があるのにロックが空いている：先頭が取得しないまま、空きが続いたら飛ばす
    $free_since //= time;
    if (time - $free_since >= $grace) {
      $skipped = $n;
      last;
    }
    flock($fh, LOCK_UN);
  } else {
    undef $free_since;
  }
  my $waited = time - $start;
  if ($waited >= $timeout) {
    drop_ticket();
    event("lock timeout after ${timeout}s; held by: " . owner_text());
    print STDERR "lock.pl: timed out after ${timeout}s waiting for $lockfile (held by: " . owner_text() . ")\n";
    exit 75;
  }
  if ($waited - $last_note >= 30 || $last_note == 0) {
    event(sprintf('lock waiting %ds; ticket %d, %d ahead; held by: %s', $waited, $ticket, $n, owner_text()));
    $last_note = $waited || 1;
  }
  sleep($n == 0 ? 0.2 : 1);
}
drop_ticket();
$SIG{$_} = 'DEFAULT' for qw(INT TERM HUP);
event(sprintf('lock skipped %d ticket(s) ahead of ticket %d: the lock was free for %ds', $skipped, $ticket, $grace)) if $skipped;
my $acquired = stamp();
event(sprintf('lock acquired %s pid=%d waited=%ds', $lockfile, $$, time - $start));

# ロックの記述子を子プロセスにも引き継ぐ
my $flags = fcntl($fh, F_GETFD, 0) or die "fcntl: $!\n";
fcntl($fh, F_SETFD, $flags & ~FD_CLOEXEC) or die "fcntl: $!\n";

my $child = fork();
die "fork failed: $!\n" unless defined $child;
if ($child == 0) {
  setpgrp(0, 0);
  $ENV{FLOW_VERIFY_LOCK_HELD} = $lockfile;
  exec { $cmd[0] } @cmd or do { print STDERR "exec failed: $!\n"; POSIX::_exit(127) };
}
# 子が exec する前にシグナルを送っても届くよう、親でもグループを設定する（どちらが先でも同じ結果）
setpgrp($child, $child);
# 所有者の記録には、このプロセスの PID と、コマンドのプロセスグループ（子の PID）を書く。このプロセスが kill -9 で
# 終わっても、グループのプロセスが残る間はロックが持たれるため、待つプロセスは group で残りを確かめられる（ps -g）
# （子はすでに実行しているため、書けなくても終わらずに記録だけ残す）
if (open(my $ow, '>', "$lockfile.owner")) {
  printf $ow "pid=%d group=%d started=%s host=%s worktree=%s command=%s\n", $$, $child, $acquired, $host, $worktree, join(' ', @cmd);
  close $ow;
} else {
  event("lock owner record not written: $!");
}

my $forwarded = '';
for my $sig (qw(INT TERM HUP)) {
  $SIG{$sig} = sub { $forwarded = $sig; kill $sig => -$child };
}
my $status;
while (1) {
  my $r = waitpid($child, 0);
  if ($r == $child) { $status = $?; last }
  last if $r == -1;
}
$status //= 1 << 8;
my $code = WIFEXITED($status) ? WEXITSTATUS($status) : 128 + WTERMSIG($status);

# 同じプロセスグループに残ったプロセスを終わらせてから解放する
if (kill 0 => -$child) {
  event(sprintf('lock cleanup: processes left in group %d; sending TERM', $child));
  kill TERM => -$child;
  my $deadline = time + 30;
  sleep 0.5 while time < $deadline && kill 0 => -$child;
  if (kill 0 => -$child) {
    event(sprintf('lock cleanup: sending KILL to group %d', $child));
    kill KILL => -$child;
    sleep 0.5;
  }
}

# 所有者の記録は、ロックを持っている間に消す（次の所有者の記録を消さないため）
unlink "$lockfile.owner";
event(sprintf('lock released %s pid=%d exit=%d%s', $lockfile, $$, $code, $forwarded ? " signal=$forwarded" : ''));
flock($fh, LOCK_UN);
close $fh;
exit $code;
