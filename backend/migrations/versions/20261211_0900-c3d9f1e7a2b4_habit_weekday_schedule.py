"""habit weekday schedule

Adds `habit.days`: which weekdays a daily goal is scheduled on, as a bitmask
(Mon = bit 0 … Sun = bit 6). Existing habits backfill to 127 (every day), so
nothing changes for them.

Revision ID: c3d9f1e7a2b4
Revises: b7c4e2a91f30
Create Date: 2026-12-11 09:00:00.000000+00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c3d9f1e7a2b4'
down_revision: Union[str, None] = 'b7c4e2a91f30'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'habit',
        sa.Column('days', sa.Integer(), nullable=False, server_default='127'),
    )
    op.alter_column('habit', 'days', server_default=None)


def downgrade() -> None:
    op.drop_column('habit', 'days')
