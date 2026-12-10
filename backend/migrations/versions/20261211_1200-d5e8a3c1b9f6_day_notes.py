"""day notes

Adds `daynote`: one short note per habit per day, kept separately from
completions (clearing a day's count never loses its note).

Revision ID: d5e8a3c1b9f6
Revises: c3d9f1e7a2b4
Create Date: 2026-12-11 12:00:00.000000+00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = 'd5e8a3c1b9f6'
down_revision: Union[str, None] = 'c3d9f1e7a2b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'daynote',
        sa.Column('id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('habit_id', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('date', sa.Date(), nullable=False),
        sa.Column('text', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['habit_id'], ['habit.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('habit_id', 'date', name='uq_daynote_habit_date'),
    )
    op.create_index(op.f('ix_daynote_habit_id'), 'daynote', ['habit_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_daynote_habit_id'), table_name='daynote')
    op.drop_table('daynote')
