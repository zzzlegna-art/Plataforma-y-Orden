#!/usr/bin/env python3
"""Exercise real concurrent PostgreSQL sessions in the isolated CI service.
No production endpoint, credentials, or commercial records are used."""
import json
import subprocess
import sys
import time

container = sys.argv[1]
actor = "00000000-0000-4000-8000-000000000001"
payload = """'{"version":1,"pasos":[]}'::jsonb"""
auth = f"set role authenticated; select set_config('request.jwt.claim.sub','{actor}',false);"
base = ["docker", "exec", "-i"]
psql = ["psql", "-X", "-A", "-t", "-q", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "nexora_test"]

def query(sql):
    return subprocess.run(base + [container] + psql, input=sql, text=True,
                          capture_output=True, timeout=15, check=True).stdout.strip()

def launch(name):
    return subprocess.Popen(base + ["-e", f"PGAPPNAME={name}", container] + psql,
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True)

def wait_for_lock(name, waiting):
    until = time.monotonic() + 12
    condition = "not l.granted" if waiting else "l.granted"
    while time.monotonic() < until:
        sql = f"""select exists (
          select 1 from pg_locks l join pg_stat_activity a on a.pid=l.pid
          where a.application_name='{name}' and l.locktype='advisory'
          and l.objid=78192346 and {condition}
        );"""
        if query(sql) == "t":
            return
        time.sleep(0.08)
    raise AssertionError(f"{name}: expected advisory lock state was not observed")

def run_pair(label, first, second, *, expected_error=None, rollback=False):
    a = launch(label + "-first")
    b = None
    try:
        # psql keeps the transaction open until we explicitly send COMMIT.
        a.stdin.write(auth + "\nBEGIN;\n" + first + ";\n")
        a.stdin.flush()
        wait_for_lock(label + "-first", False)
        b = launch(label + "-second")
        b.stdin.write(auth + "\n" + second + ";\n")
        b.stdin.flush()
        b.stdin.close()
        b.stdin = None
        wait_for_lock(label + "-second", True)
        a.stdin.write(("ROLLBACK" if rollback else "COMMIT") + ";\n")
        a.stdin.flush()
        a.stdin.close()
        a.stdin = None
        out_a, err_a = a.communicate(timeout=15)
        out_b, err_b = b.communicate(timeout=15)
        assert a.returncode == 0, err_a
        if expected_error:
            assert b.returncode != 0 and expected_error in err_b, (out_b, err_b)
            return json.loads(out_a.strip().splitlines()[-1]), None
        assert b.returncode == 0, err_b
        return (json.loads(out_a.strip().splitlines()[-1]),
                json.loads(out_b.strip().splitlines()[-1]))
    finally:
        for process in (a, b):
            if process is not None and process.poll() is None:
                process.kill()
                process.communicate(timeout=10)

def save(operation):
    return f"select public.nexora_guardar_operacion('{actor}','{operation}',{payload})"

def resolve(operation):
    return f"select public.nexora_resolver_operacion('{actor}','{operation}')"

def writes():
    return int(query(f"select writes from public.fixture_inventory where actor_id='{actor}'"))

baseline = writes()
op1 = "20000000-0000-4000-8000-000000000001"
first, replay = run_pair("same-id", save(op1), save(op1))
assert first["replayed"] is False and replay["replayed"] is True
assert writes() == baseline + 1
print("PASS: concurrent identical retries commit exactly once", flush=True)

op2 = "20000000-0000-4000-8000-000000000002"
first, result = run_pair("commit-first", save(op2), resolve(op2))
assert first["status"] == result["status"] == "confirmed"
assert writes() == baseline + 2
print("PASS: resolution waits for an in-flight commit", flush=True)

op3 = "20000000-0000-4000-8000-000000000003"
first, _ = run_pair("cancel-first", resolve(op3), save(op3), expected_error="NEXORA_OPERACION_CANCELADA")
assert first["status"] == "cancelled"
assert writes() == baseline + 2
print("PASS: cancellation prevents a late original request", flush=True)

op4 = "20000000-0000-4000-8000-000000000004"
first, retry = run_pair("rollback-first", save(op4), save(op4), rollback=True)
assert first["replayed"] is False and retry["replayed"] is False
assert writes() == baseline + 3
print("PASS: a rolled-back transaction leaves no false receipt", flush=True)
