import asyncio

from permit import Permit


async def main():
    async with Permit(token="<YOUR_API_KEY>", pdp="http://localhost:7766") as permit:
        decisions = await permit.bulk_check(
            [
                {"user": "anna@smith.com", "action": "read", "resource": "contract"},
                {"user": "anna@smith.com", "action": "create", "resource": "document"},
                {"user": "john@walker.com", "action": "sign", "resource": "contract"},
                {"user": "jane@jarvis.com", "action": "authorize", "resource": "invoice"},
            ]
        )
    # decisions[i] is the decision of the check at index i
    print(decisions)


asyncio.run(main())
