"""Free-shipping rule for the demo store checkout.

Orders whose merchandise subtotal is $50.00 or more ship free.
Subtotals are integer cents, after discounts and before tax.
"""

FREE_SHIPPING_THRESHOLD_CENTS = 5000
STANDARD_SHIPPING_CENTS = 599


def shipping_cents(subtotal_cents: int) -> int:
    """Return the shipping charge in cents for a subtotal in cents."""
    if subtotal_cents < 0:
        raise ValueError("subtotal cannot be negative")
    if subtotal_cents > FREE_SHIPPING_THRESHOLD_CENTS:
        return 0
    return STANDARD_SHIPPING_CENTS
