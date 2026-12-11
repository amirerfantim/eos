"""habit pauses

Adds `habit_pause`: stretches of days (inclusive) a habit is paused. Paused
days are treated like rest days.

Revision ID: f2b8c4d6e1a9
Revises: e7a4b2c9d1f3
Create Date: 2026-12-11 18:00:00.000000+00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = 'f2b8c4d6e1a9'
down_revision: Union[str, None] = 'e7a4b2c9d1f3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'habit_pause',
        sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('habit_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('start', sa.Date(), nullable=False),
        sa.Column('end', sa.Date(), nullable=False),
        sa.ForeignKeyConstraint(['habit_id'], ['habit.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(
        op.f('ix_habit_pause_habit_id'), 'habit_pause', ['habit_id'], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f('ix_habit_pause_habit_id'), table_name='habit_pause')
    op.drop_table('habit_pause')
