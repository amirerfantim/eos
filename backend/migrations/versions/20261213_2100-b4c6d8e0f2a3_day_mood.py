"""day mood

Adds `day_mood`: how a day felt, 1 (awful) to 5 (great), one row per day.

Revision ID: b4c6d8e0f2a3
Revises: a9d3e5f7b1c2
Create Date: 2026-12-13 21:00:00.000000+00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b4c6d8e0f2a3'
down_revision: Union[str, None] = 'a9d3e5f7b1c2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'day_mood',
        sa.Column('date', sa.Date(), nullable=False),
        sa.Column('mood', sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint('date'),
    )


def downgrade() -> None:
    op.drop_table('day_mood')
