"""Verify web sessions using prebuilt local images and the packaged backend."""

import argparse
import base64
from datetime import datetime
import json
import os
import re
import subprocess
import time
import uuid


def docker(*args, body=None, check=True):
    result = subprocess.run(
        ["docker", *args],
        input=None if body is None else json.dumps(body),
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if check and result.returncode:
        raise RuntimeError(f"Docker {args[0]} failed: {result.stderr.strip()}")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("postgres_image")
    parser.add_argument("backend_image")
    parser.add_argument("jar")
    args = parser.parse_args()
    endpoint = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}").stdout.strip()
    if os.getenv("DOCKER_HOST") or not endpoint.startswith(("npipe:////./pipe/", "unix://")):
        raise RuntimeError("The smoke test requires a local Docker engine.")
    suffix = uuid.uuid4().hex[:8]
    db, app = f"millete-web-db-{suffix}", f"millete-web-api-{suffix}"

    def request(method, path, status, *, cookie=None, body=None):
        command = ["exec", "-i", app, "curl", "--max-time", "5", "-sSi", "-X", method]
        if cookie:
            command += ["-H", f"Cookie: {cookie}"]
        if body is not None:
            command += ["-H", "Content-Type: application/json", "--data-binary", "@-"]
        response = docker(*command, f"http://127.0.0.1:8080/api/v1{path}", body=body).stdout
        headers, _, payload = response.partition("\n\n")
        code = int(headers.split()[1])
        if status is not None:
            expected = (status,) if isinstance(status, int) else status
            assert code in expected, (method, path, code, expected)
        return headers, payload

    def login(password):
        headers, body = request(
            "POST", "/auth/login", 200, body={"identifier": "web_session_probe", "password": password}
        )
        raw_cookie = re.search(r"^Set-Cookie: ([^\n]+)", headers, re.I | re.M)[1]
        cookie = raw_cookie.split(";", 1)[0]
        payload = cookie.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        session_id = json.loads(body)["sessionId"]
        assert claims["sessionId"] == session_id
        assert claims["exp"] - claims["iat"] == 172800
        assert re.search(r"Max-Age=172800(?:;|$)", raw_cookie, re.I)
        return cookie, session_id

    def denied(cookie):
        request("GET", "/profile/sessions", (401, 403), cookie=cookie)

    try:
        docker("run", "--rm", "--pull=never", "--network", "none", "-d", "--name", db,
               "-e", "POSTGRES_HOST_AUTH_METHOD=trust", args.postgres_image)
        for _ in range(25):
            if not docker("exec", db, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", check=False).returncode:
                break
            time.sleep(1)
        else:
            raise RuntimeError("Isolated PostgreSQL did not start.")
        docker("create", "--pull=never", "--network", f"container:{db}", "--name", app,
               "-e", "SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:5432/postgres",
               "-e", "SPRING_DATASOURCE_USERNAME=postgres", "-e", "SPRING_DATASOURCE_PASSWORD=throwaway",
               "--entrypoint", "java", args.backend_image, "-jar", "/tmp/probe.jar")
        docker("cp", args.jar, f"{app}:/tmp/probe.jar")
        docker("start", app)
        for _ in range(35):
            try:
                request("GET", "/health", None)
                break
            except RuntimeError:
                time.sleep(1)
        else:
            raise RuntimeError("Isolated backend did not start.")
        migration = docker("exec", db, "psql", "-X", "-U", "postgres", "-At", "-c",
                           "SELECT success FROM flyway_schema_history WHERE version = '7';")
        assert migration.stdout.strip() == "t"
        password, new_password = "Throwaway111!", "Throwaway222!"
        request("POST", "/auth/register", 201,
                body={"username": "web_session_probe", "password": password, "timezone": "UTC"})
        first, first_id = login(password)
        second, second_id = login(password)
        _, payload = request("GET", "/profile/sessions", 200, cookie=first)
        sessions = json.loads(payload)
        assert {session["id"] for session in sessions} == {first_id, second_id}
        assert all(set(session) == {"id", "active", "createdAt"} and session["active"] for session in sessions)
        stored = docker(
            "exec", db, "psql", "-X", "-U", "postgres", "-At", "-c",
            "SELECT id, active, created_at FROM public.user_sessions ORDER BY id",
        ).stdout
        expected = {}
        for row in stored.splitlines():
            session_id, active, created_at = row.split("|")
            expected[session_id] = (active == "t", datetime.fromisoformat(created_at))
        actual = {
            session["id"]: (session["active"], datetime.fromisoformat(session["createdAt"]))
            for session in sessions
        }
        assert all(type(session["active"]) is bool for session in sessions)
        assert actual == expected, (actual, expected)
        request("DELETE", f"/profile/sessions/{second_id}", 204, cookie=first)
        denied(second)
        _, payload = request("GET", "/profile/sessions", 200, cookie=first)
        assert json.loads(payload) == [s for s in sessions if s["id"] == first_id]
        print("S4 retained session values match storage and the surviving response is unchanged.")
        third, _ = login(password)
        request("DELETE", "/profile/sessions", 204, cookie=first)
        denied(third)
        fourth, _ = login(password)
        request("PUT", "/profile/password", 200, cookie=first,
                body={"currentPassword": password, "newPassword": new_password})
        denied(fourth)
        request("GET", "/profile/sessions", 200, cookie=first)
        request("POST", "/auth/logout", 200, cookie=first)
        denied(first)
        fifth, _ = login(new_password)
        sixth, _ = login(new_password)
        request("POST", "/profile/deactivate", 200, cookie=fifth, body={"password": new_password})
        denied(fifth)
        denied(sixth)
        print("Flyway V7, 48-hour token and cookie, and web session revocation passed.")
    finally:
        docker("rm", "-f", app, check=False)
        docker("stop", db, check=False)


if __name__ == "__main__":
    main()
