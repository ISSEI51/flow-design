# 一時的な診断（非出荷）。失敗した test の trace.zip（retain-on-failure で残ったものだけ）から、console の記録を書き出す。
# 使い方: python3 -I console.py <test-results-dir>
# 出力: test の directory ごとに、test の最初の step からの時間（ms）、console の種類、文。page の error event も出す。
import json, os, sys, zipfile

root = sys.argv[1]
found = 0
if os.path.isdir(root):
    for name in sorted(os.listdir(root)):
        path = os.path.join(root, name, "trace.zip")
        if not os.path.isfile(path):
            continue
        found += 1
        print(f"== {name}")
        try:
            z = zipfile.ZipFile(path)

            def events(n):
                for line in z.read(n).decode("utf-8", "replace").splitlines():
                    if line.strip():
                        try:
                            yield json.loads(line)
                        except ValueError:
                            pass

            starts = [e["startTime"] for e in events("test.trace") if e.get("type") == "before" and "startTime" in e]
            t0 = min(starts) if starts else 0
            for n in sorted(z.namelist()):
                if not n.endswith(".trace") or n == "test.trace":
                    continue
                for e in events(n):
                    kind = e.get("type")
                    if kind == "console":
                        print(f"{e.get('time', 0) - t0:9.0f} {e.get('messageType', '?'):7} {e.get('text', '')}")
                    elif kind == "event" and e.get("method") in ("pageError", "pageerror"):
                        print(f"{e.get('time', 0) - t0:9.0f} pageerror {json.dumps(e.get('params'), ensure_ascii=False)[:400]}")
        except Exception as error:  # 読めない trace も記録に残す
            print(f"(trace not readable: {error})")
print(f"traces {found}")
