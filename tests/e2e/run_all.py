"""Run every browser suite against the built app.

    npm run build && npm run test:e2e

Starts `vite preview` on :4173 unless NSF_BASE already answers, runs each test_*.py in its own process,
prints a summary and exits non-zero if anything failed. Pass suite names to run only those:
    python3 tests/e2e/run_all.py test_charges test_engine
"""
import os, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BASE = os.environ.get("NSF_BASE", "http://localhost:4173/")

def up():
    try:
        return urllib.request.urlopen(BASE, timeout=2).status == 200
    except Exception:
        return False

def main():
    server = None
    if not up():
        if not os.path.exists(os.path.join(ROOT, "dist", "index.html")):
            sys.exit("No build found: run `npm run build` first.")
        server = subprocess.Popen(["npx", "vite", "preview", "--port", "4173", "--strictPort"], cwd=ROOT,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(60):
            if up(): break
            time.sleep(0.5)
        else:
            server.kill(); sys.exit("vite preview did not start on :4173")
    wanted = [a if a.endswith(".py") else a + ".py" for a in sys.argv[1:]]
    suites = wanted or sorted(f for f in os.listdir(HERE) if f.startswith("test_") and f.endswith(".py"))
    results = []
    try:
        for s in suites:
            t0 = time.time()
            r = subprocess.run([sys.executable, os.path.join(HERE, s)], cwd=HERE, capture_output=True, text=True, timeout=900)
            out = (r.stdout or "") + (r.stderr or "")
            summary = next((l for l in reversed(out.splitlines()) if "checks," in l), out.strip().splitlines()[-1] if out.strip() else "")
            results.append((s, r.returncode == 0, summary, time.time() - t0))
            print(f"{'ok  ' if r.returncode == 0 else 'FAIL'} {s:22} {summary}  ({time.time() - t0:.0f}s)", flush=True)
            if r.returncode != 0:
                keep = [l for l in out.splitlines() if l.startswith(("FAIL", " -", "  - ", "Call log", "Traceback", "  File", "page errors", "playwright")) or "Error" in l]
                print("\n".join("     " + l for l in keep[-40:]))
                if os.environ.get("GITHUB_ACTIONS"):  # also as annotations, readable from the PR without the full log
                    for l in [l for l in keep if l.startswith(("FAIL", "playwright"))][:10]:
                        print(f"::error title={s}::{l[:300]}")
    finally:
        if server: server.terminate()
    bad = [s for s, ok, _, _ in results if not ok]
    print(f"\n{len(results) - len(bad)}/{len(results)} suites passed" + (f" · failed: {', '.join(bad)}" if bad else ""))
    sys.exit(1 if bad else 0)

if __name__ == "__main__":
    main()
