"""Administrator CLI for PFIS accounts.

Examples (run inside backend/ with the virtualenv active):
    python -m app.auth_cli create-user --email admin@example.com --name "Admin"
    python -m app.auth_cli create-user --email ops@example.com --role operator
    python -m app.auth_cli list-users
    python -m app.auth_cli reset-password --email admin@example.com
    python -m app.auth_cli delete-user --email old@example.com

Passwords are prompted for by default and never printed. ``--password`` exists
for automated deployments but is less safe because it can land in shell history.
"""
from __future__ import annotations

import argparse
import getpass
import sys
from datetime import datetime, timezone

from app.auth import (
    hash_password,
    is_valid_email,
    normalize_email,
    validate_password_strength,
)
from app.config import Settings
from app.storage.db import Repository


def _repository() -> Repository:
    return Repository(Settings.from_env().db_path)


def _read_password(supplied: str | None) -> str:
    if supplied is not None:
        password = supplied
    else:
        password = getpass.getpass("Password: ")
        confirm = getpass.getpass("Confirm password: ")
        if password != confirm:
            raise SystemExit("Passwords do not match.")
    try:
        validate_password_strength(password)
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc
    return password


def _find_user(repo: Repository, email: str) -> dict:
    user = repo.get_user_by_email(normalize_email(email))
    if not user:
        raise SystemExit(f"No user found with email {normalize_email(email)}")
    return user


def command_create_user(repo: Repository, args: argparse.Namespace) -> int:
    email = normalize_email(args.email)
    if not is_valid_email(email):
        raise SystemExit("Enter a valid email address.")
    if repo.get_user_by_email(email):
        raise SystemExit(f"A user with email {email} already exists.")
    password = _read_password(args.password)
    user = repo.create_user(
        email,
        (args.name or email.split("@")[0]).strip() or email,
        hash_password(password),
        args.role,
    )
    print(f"Created {user['role']} account {user['email']} (id {user['id']}).")
    return 0


def command_list_users(repo: Repository, args: argparse.Namespace) -> int:
    users = repo.list_users()
    if not users:
        print("No users exist yet.")
        return 0
    print(f"{'ID':>4}  {'EMAIL':<34} {'NAME':<22} {'ROLE':<10} {'STATUS'}")
    print("-" * 92)
    for user in users:
        created = datetime.fromtimestamp(user["created_at"], tz=timezone.utc).strftime("%Y-%m-%d")
        status = "disabled" if user["disabled"] else f"active ({created})"
        print(
            f"{user['id']:>4}  {user['email']:<34} {user['display_name'][:22]:<22} "
            f"{user['role']:<10} {status}"
        )
    return 0


def command_reset_password(repo: Repository, args: argparse.Namespace) -> int:
    user = _find_user(repo, args.email)
    password = _read_password(args.password)
    repo.update_user_password(user["id"], hash_password(password))
    repo.delete_user_sessions(user["id"])
    print(f"Password reset for {user['email']}. Existing sessions were signed out.")
    return 0


def command_delete_user(repo: Repository, args: argparse.Namespace) -> int:
    user = _find_user(repo, args.email)
    if repo.count_users() <= 1:
        raise SystemExit("Refusing to delete the last remaining user; create a replacement first.")
    if not args.yes:
        answer = input(f"Delete {user['email']} and all their sessions? [y/N] ").strip().lower()
        if answer not in {"y", "yes"}:
            print("Cancelled.")
            return 1
    repo.delete_user(user["id"])
    print(f"Deleted {user['email']}.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m app.auth_cli", description="Manage PFIS user accounts.")
    sub = parser.add_subparsers(dest="command", required=True)

    create = sub.add_parser("create-user", help="Create a local PFIS account")
    create.add_argument("--email", required=True)
    create.add_argument("--name", default="")
    create.add_argument("--role", default="admin", choices=["admin", "operator", "viewer"])
    create.add_argument("--password", default=None, help="Avoid this flag on shared machines; prefer the prompt")
    create.set_defaults(func=command_create_user)

    listing = sub.add_parser("list-users", help="List PFIS accounts")
    listing.set_defaults(func=command_list_users)

    reset = sub.add_parser("reset-password", help="Reset a password and revoke that user's sessions")
    reset.add_argument("--email", required=True)
    reset.add_argument("--password", default=None, help="Avoid this flag on shared machines; prefer the prompt")
    reset.set_defaults(func=command_reset_password)

    delete = sub.add_parser("delete-user", help="Delete an account and all its sessions")
    delete.add_argument("--email", required=True)
    delete.add_argument("--yes", action="store_true", help="Skip the confirmation prompt")
    delete.set_defaults(func=command_delete_user)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    repo = _repository()
    return int(args.func(repo, args))


if __name__ == "__main__":
    sys.exit(main())
