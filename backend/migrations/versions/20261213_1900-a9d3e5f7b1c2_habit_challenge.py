"""habit challenge

Adds `challenge_start` / `challenge_end` to `habit`: an optional stretch of days
(inclusive) with a finish line, e.g. "30 days no sugar".

Revision ID: a9d3e5f7b1c2
Revises: f2b8c4d6e1a9
Create Date: 2026-12-13 19:00:00.000000+00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a9d3e5f7b1c2'
down_revision: Union[str, None] = 'f2b8c4d6e1a9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('habit', sa.Column('challenge_start', sa.Date(), nullable=True))
    op.add_column('habit', sa.Column('challenge_end', sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column('habit', 'challenge_end')
    op.drop_column('habit', 'challenge_start')
