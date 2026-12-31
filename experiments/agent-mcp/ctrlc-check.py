"""A REAL Ctrl+C (the console event, not a simulated signal) while match.mjs is
waiting on a client. The client is fake: no model, no account. Windows only.
    python ctrlc-check.py
"""
import ctypes, json, os, pathlib, shutil, subprocess, sys, tempfile, time

here = pathlib.Path(__file__).resolve().parent
kernel = ctypes.windll.kernel32

if len(sys.argv) == 3 and sys.argv[1] == "send":
    kernel.FreeConsole()
    if not kernel.AttachConsole(int(sys.argv[2])):
        sys.exit(2)
    kernel.SetConsoleCtrlHandler(None, True)  # not to die of our own event
    sys.exit(0 if kernel.GenerateConsoleCtrlEvent(0, 0) else 3)


def alive(pid):
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        return False
    code = ctypes.c_ulong()
    kernel.GetExitCodeProcess(handle, ctypes.byref(code))
    kernel.CloseHandle(handle)
    return code.value == 259


def leftovers():
    temp = pathlib.Path(tempfile.gettempdir())
    return ({p.name for p in temp.glob("chess-seat-*")} | {p.name for p in temp.glob("chess-client-*")}
            | {n for n in os.listdir("\\\\.\\pipe\\") if n.startswith("chess-agent-")})


def launcher(work):
    """The same for launcher.mjs, which has both seats open."""
    before = leftovers()
    hidden = subprocess.STARTUPINFO()
    hidden.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    hidden.wShowWindow = 0
    path = work / "launcher.txt"
    with open(path, "wb") as out:
        process = subprocess.Popen(["node", "launcher.mjs", "--port", "4497", "--minutes", "2"], cwd=here,
                                   stdin=subprocess.PIPE, stdout=out, stderr=out,
                                   creationflags=subprocess.CREATE_NEW_CONSOLE, startupinfo=hidden)
        until = time.time() + 90
        while b"Se cierra sola" not in path.read_bytes() and time.time() < until and process.poll() is None:
            time.sleep(0.2)
        subprocess.run([sys.executable, __file__, "send", str(process.pid)])
        try:
            code = process.wait(timeout=60)
        except subprocess.TimeoutExpired:
            process.kill()
            code = None
    time.sleep(1)
    text = path.read_text(encoding="utf-8", errors="replace")
    return {"lanzador: salió bien y llegó al resumen": code == 0 and "peticiones HTTP" in text,
            "lanzador: sin plazas ni tuberías nuevas": not (leftovers() - before)}


work = pathlib.Path(tempfile.mkdtemp(prefix="chess-ctrlc-"))
try:
    script = work / "bin/node_modules/@openai/codex/bin/codex.js"
    script.parent.mkdir(parents=True)
    (work / "bin/codex.cmd").write_text("")
    report = work / "report"
    script.write_text(
        "const args=process.argv.slice(2)\n"
        "if(args[0]==='login') process.exit(0)\n"
        f"else import({json.dumps((here / 'fake-client.mjs').as_uri())}).then(m=>m.act({{mode:'hang',kind:'codex',"
        f"marker:'unused-marker',report:{json.dumps(str(report))},temp:{json.dumps(tempfile.gettempdir())},bridge:[]}}))\n")
    env = dict(os.environ, PATH=str(work / "bin") + os.pathsep + os.environ["PATH"])
    before = leftovers()
    kernel.SetConsoleCtrlHandler(None, False)  # children must not inherit "ignore Ctrl+C"
    hidden = subprocess.STARTUPINFO()
    hidden.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    hidden.wShowWindow = 0
    with open(work / "out.txt", "wb") as out:
        match = subprocess.Popen(
            ["node", "match.mjs", "--white", "codex", "--black", "codex", "--plies", "2", "--profiles", str(work / "profiles")],
            cwd=here, env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=out,
            creationflags=subprocess.CREATE_NEW_CONSOLE, startupinfo=hidden)
        pids_file = pathlib.Path(str(report) + ".pids")
        until = time.time() + 90
        while not pids_file.exists() and time.time() < until and match.poll() is None:
            time.sleep(0.2)
        started = pids_file.exists()
        sent = subprocess.run([sys.executable, __file__, "send", str(match.pid)]).returncode if started else None
        try:
            code = match.wait(timeout=60)
        except subprocess.TimeoutExpired:
            match.kill()
            code = "no terminó"
    time.sleep(1)
    pids = json.loads(pids_file.read_text().splitlines()[0]) if started else []
    output = (work / "out.txt").read_text(encoding="utf-8", errors="replace")
    checks = {
        "el cliente llegó a arrancar": started,
        "se envió Ctrl+C": sent == 0,
        "match.mjs salió con 130": code == 130,
        "avisó de que limpió": "Interrumpida y limpiada" in output,
        "sin aviso de limpieza incompleta": "incompleta" not in output,
        "cliente y su subproceso terminados": bool(pids) and not any(alive(p) for p in pids),
        "sin plazas, carpetas ni tuberías nuevas": not (leftovers() - before),
    }
    checks.update(launcher(work))
    for name, ok in checks.items():
        print(("bien   " if ok else "FALLA  ") + name)
    if not all(checks.values()):
        print("código:", code, "| salida:", output[-600:])
    sys.exit(0 if all(checks.values()) else 1)
finally:
    shutil.rmtree(work, ignore_errors=True)
