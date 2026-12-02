"""Verify web sessions using prebuilt local images and the packaged backend."""

import argparse
import base64
from datetime import datetime
import json
import os
from pathlib import Path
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
    parser.add_argument("--upgrade-from-v4", action="store_true")
    parser.add_argument("--market-seed")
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

    def sql(statement):
        return docker("exec", db, "psql", "-X", "-U", "postgres", "-v", "ON_ERROR_STOP=1",
                      "-At", "-c", statement).stdout.strip()

    def start_app(*environment):
        env = [flag for value in environment for flag in ("-e", value)]
        docker("create", "--pull=never", "--network", f"container:{db}", "--name", app,
               "-e", "SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:5432/postgres",
               "-e", "SPRING_DATASOURCE_USERNAME=postgres", "-e", "SPRING_DATASOURCE_PASSWORD=throwaway",
               *env, "--entrypoint", "java", args.backend_image, "-jar", "/tmp/probe.jar")
        docker("cp", args.jar, f"{app}:/tmp/probe.jar")
        docker("start", app)
        for _ in range(35):
            try:
                request("GET", "/health", None)
                return
            except RuntimeError:
                time.sleep(1)
        raise RuntimeError("Isolated backend did not start.")

    try:
        docker("run", "--rm", "--pull=never", "--network", "none", "-d", "--name", db,
               "-e", "POSTGRES_HOST_AUTH_METHOD=trust", args.postgres_image)
        for _ in range(25):
            if not docker("exec", db, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", check=False).returncode:
                break
            time.sleep(1)
        else:
            raise RuntimeError("Isolated PostgreSQL did not start.")
        checksums = "SELECT version, checksum FROM flyway_schema_history WHERE installed_rank <= 4 ORDER BY installed_rank"
        if args.upgrade_from_v4:
            start_app("SPRING_FLYWAY_TARGET=4", "SPRING_JPA_HIBERNATE_DDL_AUTO=none")
            assert sql("SELECT max(version) FROM flyway_schema_history WHERE success") == "4"
            baseline = sql(checksums)
            sql("""
                INSERT INTO users (id, username, password, created_at, modified_at, is_premium, license, premium_tier)
                VALUES ('10000000-0000-0000-0000-000000000001', 'v4_fixture', 'fixture',
                        '2026-03-09 08:00:00', '2026-03-09 08:00:00', true, 'fixture', 'PRO');
                INSERT INTO user_sessions (id, user_id, channel, created_at, modified_at, active) VALUES
                    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
                     'WEB', '2026-03-09 08:00:00', '2026-03-09 08:00:00', true),
                    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
                     'WEB', '2026-03-09 09:00:00', '2026-03-09 09:00:00', false);
                """)
            query = "SELECT id, user_id, active, created_at {} FROM user_sessions ORDER BY id"
            before = sql(query.format("AT TIME ZONE 'Europe/Madrid'"))
            docker("rm", "-f", app)
        start_app()
        assert sql("SELECT string_agg(version, ',' ORDER BY installed_rank) "
                   "FROM flyway_schema_history WHERE success AND version IS NOT NULL") == "1,2,3,4,5"
        assert sql("SELECT string_agg(column_name, ',' ORDER BY column_name) "
                   "FROM information_schema.columns WHERE table_schema='public' "
                   "AND table_name='user_sessions'") == "active,created_at,id,user_id"
        assert sql("SELECT count(*) FROM information_schema.columns WHERE table_schema='public' "
                   "AND table_name='users' AND column_name IN ('is_premium', 'license', 'premium_tier')") == "0"
        if args.upgrade_from_v4:
            assert sql(checksums) == baseline and sql(query.format("")) == before
            assert sql("SELECT count(*) FROM users WHERE username='v4_fixture'") == "1"
            print("V4 upgrade preserved prior checksums, users and active/inactive sessions.")
        password, new_password = "Throwaway111!", "Throwaway222!"
        request("POST", "/auth/register", 201,
                body={"username": "web_session_probe", "password": password, "timezone": "UTC"})
        first, first_id = login(password)
        if args.market_seed:
            docker("cp", args.market_seed, f"{db}:/tmp/market-seed.sql")
            seed = ("exec", db, "psql", "-X", "-U", "postgres", "-v", "ON_ERROR_STOP=1",
                    "-q", "-f", "/tmp/market-seed.sql")
            docker(*seed)
            count = sql("SELECT count(*) FROM asset_prices")
            assert int(count) > 0
            docker(*seed)
            assert sql("SELECT count(*) FROM asset_prices") == count
            assert sql("SELECT count(*) FROM information_schema.columns WHERE table_schema='public' "
                       "AND table_name='asset_prices' "
                       "AND column_name IN ('open','high','low','adjusted_close','volume')") == "0"
            asset = sql("SELECT id FROM shared_assets WHERE symbol='AAVE'")
            _, payload = request(
                "GET", f"/investments/shared-assets/{asset}/prices?"
                "from=2024-11-04T00:00:00Z&to=2024-11-04T12:00:00Z", 200, cookie=first,
            )
            point, = json.loads(payload)["content"]
            assert set(point) == {
                "id", "sharedAssetId", "priceDate", "timestamp", "close",
                "quality", "currency", "source", "fetchedAt",
            }
            assert (point["priceDate"], point["timestamp"], point["quality"]) == (
                "2024-11-03", "2024-11-04T00:00:00Z", "INTRADAY",
            )
            root = Path(__file__).resolve().parents[2]
            repository = root / (
                "backend/src/main/java/com/puntomartinez/millete/investments/"
                "infrastructure/out/persistence/postgresql/repository/JpaAssetPriceRepository.java"
            )
            native_upsert = re.search(
                r'@Query\(value = """(.+?)""", nativeQuery = true\)',
                repository.read_text(encoding="utf-8"), re.S,
            )[1]
            parameters = ("id", "sharedAssetId", "priceDate", "timestamp",
                          "close", "quality", "currency", "source", "fetchedAt")
            indexes = {name: index for index, name in enumerate(parameters, 1)}
            native_upsert = re.sub(r":(\w+)", lambda match: f"${indexes[match[1]]}", native_upsert)
            sql(f"""
                PREPARE save_price (uuid,uuid,date,timestamptz,numeric,integer,text,text,timestamptz)
                AS {native_upsert};
                EXECUTE save_price (gen_random_uuid(),'{asset}','2024-11-01','2024-11-01T18:00Z',9,1,
                                    'USD','FIXTURE','2024-11-01T18:00Z');
                EXECUTE save_price (gen_random_uuid(),'{asset}','2024-11-01','2024-11-01T19:00Z',10,1,
                                    'USD','FIXTURE','2024-11-01T19:00Z');
                """)
            assert sql(f"SELECT close::int FROM asset_prices WHERE shared_asset_id='{asset}' "
                       "AND price_date='2024-11-01'") == "10"
            sql(f"""
                PREPARE save_price (uuid,uuid,date,timestamptz,numeric,integer,text,text,timestamptz)
                AS {native_upsert};
                EXECUTE save_price (gen_random_uuid(),'{asset}','2024-11-01','2024-11-01T20:00Z',11,2,
                                    'USD','ADJUSTED','2024-11-01T20:00Z');
                EXECUTE save_price (gen_random_uuid(),'{asset}','2024-11-01','2024-11-01T20:00Z',12,3,
                                    'USD','CLOSE','2024-11-01T20:00Z');
                EXECUTE save_price (gen_random_uuid(),'{asset}','2024-11-01','2024-11-01T21:00Z',99,1,
                                    'USD','LATER','2024-11-01T21:00Z');
                """)
            prices_url = f"/investments/shared-assets/{asset}/prices?from=2024-11-01T00:00:00Z"
            _, payload = request("GET", prices_url + "&to=2024-11-01T23:59:59Z", 200, cookie=first)
            point, = json.loads(payload)["content"]
            assert (point["close"], point["quality"], point["source"]) == (12, "CLOSE", "CLOSE")
            _, payload = request("GET", prices_url + "&to=2024-11-01T19:59:59Z", 200, cookie=first)
            assert json.loads(payload)["content"] == []
            hash_rows = ("SELECT md5(string_agg(to_jsonb(p)::text, ',' ORDER BY id)) "
                         "FROM asset_prices p")
            snapshot = sql(hash_rows)
            for params, error in (
                ("'2024-11-01',5,1", 'unique constraint "uq_asset_price_asset_date"'),
                ("'2024-11-02',-1,1", 'check constraint "asset_prices_close_check"'),
                ("'2024-11-02',5,4", 'check constraint "asset_prices_price_quality_check"'),
                ("'2024-11-02',NULL,1", 'null value in column "close"'),
            ):
                date, close, quality = params.split(',')
                result = docker('exec', db, 'psql', '-X', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1',
                    '-At', '-c', f"INSERT INTO asset_prices (id,shared_asset_id,price_date,price_timestamp,"
                    f"close,price_quality,currency,source,fetched_at) VALUES (gen_random_uuid(),'{asset}',"
                    f"{date},'2024-11-02T18:00Z',{close},{quality},'USD','VERIFIER','2024-11-02T19:00Z')",
                    check=False)
                assert result.returncode == 1 and error in result.stderr, result
                assert sql(hash_rows) == snapshot
            for suffix, message in (("&to=2024-10-31T23:59:59Z", "from no puede ser posterior a to."),
                                    ("&to=2024-11-02T00:00:00Z&size=0", "page debe ser >= 0 y size entre 1 y 200.")):
                _, failure = request('GET', prices_url + suffix, 400, cookie=first)
                assert message in failure, failure
                assert sql(hash_rows) == snapshot
            print('Independent storage constraints and API rejections preserved the full price-row digest.')
            print(f"Imported {count} daily price samples twice without duplicates; price API passed.")
        second, second_id = login(password)
        _, payload = request("GET", "/profile/sessions", 200, cookie=first)
        sessions = json.loads(payload)
        assert {session["id"] for session in sessions} == {first_id, second_id}
        assert all(set(session) == {"id", "active", "createdAt"} and session["active"] for session in sessions)
        stored = docker(
            "exec", db, "psql", "-X", "-U", "postgres", "-At", "-c",
            "SELECT id, active, created_at FROM public.user_sessions "
            "WHERE user_id = (SELECT id FROM users WHERE username = 'web_session_probe') ORDER BY id",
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
        print("Flyway V1–V5, 48-hour token and cookie, and web session revocation passed.")
    finally:
        docker("rm", "-f", app, check=False)
        docker("stop", db, check=False)


if __name__ == "__main__":
    main()
