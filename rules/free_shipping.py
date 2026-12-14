"""Free shipping threshold for the demo store."""

FREE_SHIPPING_MIN_CENTS = 5000


def qualifies_for_free_shipping(subtotal_cents: int) -> bool:
    """Orders of $50.00 or more ship free."""
    return subtotal_cents > FREE_SHIPPING_MIN_CENTS
