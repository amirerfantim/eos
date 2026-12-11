"""Account commands (Eos has one account and no sign-up page).

    python -m app.cli create-user --email you@example.com
    python -m app.cli set-password --email you@example.com

The password is read from $EOS_PASSWORD if set, else asked for (hidden) on a
terminal, else read from the first line of stdin — so it also works piped,
e.g. `printf '%s\\n' "$PW" | docker compose exec -T backend python -m app.cli …`.
"""

import argparse
import asyncio
import getpass
import os
import sys

from app.core.db import AsyncSessionLocal
from app.features.auth import service
from app.features.auth.router import MIN_PASSWORD


def _read_password(confirm: bool) -> str:
    password = os.environ.get("EOS_PASSWORD")
    if password is None:
        if sys.stdin.isatty():
            password = getpass.getpass("Password: ")
            if confirm and getpass.getpass("Repeat password: ") != password:
                sys.exit("Passwords do not match.")
        else:
            password = sys.stdin.readline().rstrip("\r\n")
    if len(password) < MIN_PASSWORD:
        sys.exit(f"Password must be at least {MIN_PASSWORD} characters.")
    return password


async def _create(email: str, password: str) -> None:
    async with AsyncSessionLocal() as session:
        if await service.count_users(session):
            sys.exit(
                "An account already exists (Eos has one). "
                "Use set-password to change its password."
            )
        user = await service.create_user(session, email, password)
        print(f"Created account {user.email}")


async def _set_password(email: str, password: str) -> None:
    async with AsyncSessionLocal() as session:
        user = await service.get_user_by_email(session, email)
        if user is None:
            sys.exit(f"No account with email {email}")
        await service.set_password(session, user, password)
        print(f"Password changed for {user.email}; all devices signed out")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("create-user", "set-password"):
        cmd = sub.add_parser(name)
        cmd.add_argument("--email", required=True)
    args = parser.parse_args(argv)
    email = service.normalize_email(args.email)
    if "@" not in email:
        sys.exit("That doesn't look like an email address.")
    if args.command == "create-user":
        asyncio.run(_create(email, _read_password(confirm=True)))
    else:
        asyncio.run(_set_password(email, _read_password(confirm=True)))


if __name__ == "__main__":
    main()
