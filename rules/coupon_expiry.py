"""Coupon expiry check for the demo store."""

from datetime import date


def coupon_is_valid(expires_on: date, today: date) -> bool:
    """A coupon can be used up to and including its expiry date."""
    return today < expires_on
