"""Regression: adversarial Grill stays soft without these promotions/locks."""

from __future__ import annotations

from app.grill.modes import (
    BehaviouralMode,
    detect_behavioural_mode,
    is_contradiction_heavy,
    signals_objective_pivot,
)
from app.grill.policy import ReviewAction, decide_review_policy
from app.grill.reasoning import merge_reasoning_into_analysis
from app.projects.models import OpenQuestion, ProjectState
from app.projects.state_apply import apply_state_patch
from app.providers.base import StatePatch


def test_contradiction_heavy_promotes_explore_to_review():
    msg = (
        "hmm sentiment feels kinda done to death? isn't a tiny RAG chatbot over my "
        "course pdfs also optimal? budget is basically free / colab only. no paid apis"
    )
    assert is_contradiction_heavy(msg)
    assert (
        detect_behavioural_mode(msg, current=BehaviouralMode.EXPLORE)
        == BehaviouralMode.REVIEW
    )


def test_grill_me_stretch_scope_promotes_to_review():
    msg = (
        "isn't adding speech-to-text also optimal? or multilingual nepali+english? "
        "i only have evenings after class. grill me if im being unrealistic"
    )
    assert (
        detect_behavioural_mode(msg, current=BehaviouralMode.PLAN)
        == BehaviouralMode.REVIEW
    )


def test_casual_intro_stays_explore():
    msg = "I'm taking an NLP course and thinking about a solo project."
    assert not is_contradiction_heavy(msg)
    assert detect_behavioural_mode(msg) == BehaviouralMode.EXPLORE


def test_policy_marks_contradiction_heavy_as_two_model():
    project = ProjectState(id="p1", name="nlp", objective="sentiment tool")
    decision = decide_review_policy(
        message=(
            "isn't classical tfidf also optimal for a free school demo? "
            "i keep changing my mind between rag and transformers"
        ),
        project=project,
        intensity="normal",
        critic_available=True,
    )
    assert decision.action == ReviewAction.TWO_MODEL
    assert "contradiction_heavy" in decision.reason


def test_objective_replace_flag_overwrites():
    project = ProjectState(
        id="p1",
        name="nlp",
        objective="Build a sentiment analysis tool for college.",
    )
    updated, _ = apply_state_patch(
        project,
        StatePatch(
            objective="Course Notes Search and Summarization Tool",
            replace_objective=True,
        ),
    )
    assert "Course Notes" in (updated.objective or "")


def test_objective_write_once_still_asks_confirm_without_replace():
    project = ProjectState(
        id="p1",
        name="nlp",
        objective="Build a sentiment analysis tool for college.",
    )
    updated, _ = apply_state_patch(
        project,
        StatePatch(objective="Course Notes Search and Summarization Tool"),
    )
    assert updated.objective.startswith("Build a sentiment")
    assert any(
        "Confirm updated objective:" in (q.text or "") for q in updated.open_questions
    )


def test_pending_confirm_question_allows_objective_replace():
    cleaned = "Course Notes Search and Summarization Tool"
    project = ProjectState(
        id="p1",
        name="nlp",
        objective="Build a sentiment analysis tool for college.",
        open_questions=[
            OpenQuestion(text=f"Confirm updated objective: {cleaned}", priority="high")
        ],
    )
    updated, _ = apply_state_patch(project, StatePatch(objective=cleaned))
    assert updated.objective == cleaned
    assert not any(
        "Confirm updated objective:" in (q.text or "") for q in updated.open_questions
    )


def test_objective_pivot_signal():
    assert signals_objective_pivot(
        "sentiment feels kinda done to death? isn't a tiny RAG also optimal?"
    )
    assert signals_objective_pivot("ok please just pick one path for me")


def test_mentor_emits_findings_for_free_vs_rag_brief():
    project = ProjectState(
        id="p1",
        name="nlp",
        objective="Build a sentiment analysis tool for college.",
        tech_stack=["Python", "FastAPI"],
    )
    msg = (
        "isn't a tiny RAG chatbot also optimal? budget is basically free / colab only. "
        "no paid apis if possible"
    )
    _reply, findings, _patch, mentor = merge_reasoning_into_analysis(
        "RAG could work.",
        project,
        msg,
        mode=BehaviouralMode.REVIEW,
    )
    assert findings or mentor.contradictions
    kinds = {c.kind.value if hasattr(c.kind, "value") else str(c.kind) for c in mentor.contradictions}
    assert findings or kinds
