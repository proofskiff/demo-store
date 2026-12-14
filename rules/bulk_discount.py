"""Order-total discount for the demo store (job 4238 Code Review fixture)."""


def bulk_discount_cents(subtotal_cents: int) -> int:
    """10% off orders of $100.00 or more, rounded down to whole cents."""
    if subtotal_cents > 10000:
        return subtotal_cents // 10
    return 0
