"""PATCH con ``null`` explícito: 422 en columnas NOT NULL, no 500."""

import pytest

from tests.helpers import create_account, create_category, create_transaction


@pytest.fixture(name="seeded")
def seeded_fixture(client, world):
    headers = world["headers1"]
    category = create_category(client, headers)
    account = create_account(client, headers)
    tx = create_transaction(client, headers, category["id"], account["id"])
    rule = client.post(
        "/recurring-rules",
        json={
            "type": "expense", "amount": 50.0, "categoryId": category["id"],
            "accountId": account["id"], "frequency": "monthly", "nextRunDate": "2099-01-01",
        },
        headers=headers,
    )
    assert rule.status_code == 201, rule.text
    return {"headers": headers, "category": category, "account": account, "tx": tx, "rule": rule.json()}


@pytest.mark.parametrize(
    ("kind", "field"),
    [
        ("tx", "amount"), ("tx", "type"), ("tx", "accountId"), ("tx", "date"), ("tx", "categoryId"),
        ("account", "name"), ("account", "kind"), ("account", "openingBalance"),
        ("rule", "amount"), ("rule", "active"),
        ("category", "name"), ("category", "icon"), ("category", "color"),
        ("category", "type"), ("category", "active"),
    ],
)
def test_patch_null_on_required_field_returns_422(client, seeded, kind, field):
    url = {
        "tx": f"/transactions/{seeded['tx']['id']}",
        "account": f"/accounts/{seeded['account']['id']}",
        "rule": f"/recurring-rules/{seeded['rule']['id']}",
        "category": f"/categories/{seeded['category']['id']}",
    }[kind]
    resp = client.patch(url, json={field: None}, headers=seeded["headers"])
    assert resp.status_code == 422, resp.text


def test_patch_null_still_clears_nullable_fields(client, seeded):
    headers = seeded["headers"]
    tx = seeded["tx"]
    assert client.patch(f"/transactions/{tx['id']}", json={"note": "x"}, headers=headers).status_code == 200
    resp = client.patch(f"/transactions/{tx['id']}", json={"note": None}, headers=headers)
    assert resp.status_code == 200 and resp.json()["note"] is None
    account = seeded["account"]
    assert client.patch(f"/accounts/{account['id']}", json={"bank": "BBVA"}, headers=headers).status_code == 200
    resp = client.patch(f"/accounts/{account['id']}", json={"bank": None}, headers=headers)
    assert resp.status_code == 200 and resp.json()["bank"] is None
    resp = client.patch(f"/recurring-rules/{seeded['rule']['id']}", json={"note": None}, headers=headers)
    assert resp.status_code == 200


def test_patch_budget_null_amount_returns_422(client, seeded):
    headers = seeded["headers"]
    budget = client.post(
        "/budgets", json={"categoryId": seeded["category"]["id"], "amount": 100}, headers=headers
    )
    assert budget.status_code == 201, budget.text
    resp = client.patch(f"/budgets/{budget.json()['id']}", json={"amount": None}, headers=headers)
    assert resp.status_code == 422
