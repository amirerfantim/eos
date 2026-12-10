"""habit archive + timezone-aware created_at

Adds `habit.archived_at` (NULL = active). An archived habit leaves the list
from its archive day on, but still counts toward earlier days' rates.

Also aligns `habit.created_at` with the model, which is timezone-aware: the
first migration created it as a naive TIMESTAMP. Stored values are UTC (the
app writes UTC), so they are converted AT TIME ZONE 'UTC' — no value shifts.

Revision ID: b7c4e2a91f30
Revises: a1b2c3d4e5f6
Create Date: 2026-12-10 18:00:00.000000+00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b7c4e2a91f30'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column(
        'habit',
        'created_at',
        type_=sa.DateTime(timezone=True),
        existing_type=sa.DateTime(),
        existing_nullable=False,
        postgresql_using="created_at AT TIME ZONE 'UTC'",
    )
    op.add_column(
        'habit',
        sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column('habit', 'archived_at')
    op.alter_column(
        'habit',
        'created_at',
        type_=sa.DateTime(),
        existing_type=sa.DateTime(timezone=True),
        existing_nullable=False,
        postgresql_using="created_at AT TIME ZONE 'UTC'",
    )
