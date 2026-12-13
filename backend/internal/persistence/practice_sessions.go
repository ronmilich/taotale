package persistence

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice"
)

const (
	PracticeStart        = "START"
	PracticeReveal       = "REVEAL"
	PracticeRate         = "RATE"
	PracticeUndo         = "UNDO"
	PracticePause        = "PAUSE"
	PracticeResume       = "RESUME"
	PracticeEnd          = "END"
	PracticeTakeover     = "TAKEOVER"
	PracticeCloseResults = "CLOSE_RESULTS"
)

type PracticeCommand struct {
	Operation                                string
	SessionID, Key, ControllerToken          pgtype.UUID
	AttemptID                                pgtype.UUID
	Rating                                   string
	ExpectedVersion, ExpectedControllerEpoch int64
	Config                                   *practice.Config // Start only
}

type PracticeConflict struct {
	Code           string
	SessionID      pgtype.UUID
	Version, Epoch int64
}

func (e *PracticeConflict) Error() string { return e.Code }

func sessionConflict(code string, s queries.PracticeSession) error {
	return &PracticeConflict{code, s.ID, s.Version, s.ControllerEpoch}
}

type PracticeFilterValues struct {
	Status          string        `json:"status,omitempty"`
	TopicIDs        []pgtype.UUID `json:"topicIds,omitempty"`
	LibraryItemIDs  []pgtype.UUID `json:"libraryItemIds,omitempty"`
	MinimumFailures int           `json:"minimumPreviousFailures,omitempty"`
}

type storedPracticeFilters struct {
	Version int `json:"version"`
	PracticeFilterValues
}

// This encoding is persisted as a digest. Keep it independent of changes
// to the service command struct and to the selector's internal configuration.
type practiceIntentV1 struct {
	Version         int                   `json:"v"`
	Operation       string                `json:"operation"`
	Session         pgtype.UUID           `json:"session"`
	Key             pgtype.UUID           `json:"key"`
	ExpectedVersion int64                 `json:"expectedVersion,omitempty"`
	ControllerToken pgtype.UUID           `json:"controllerToken,omitzero"`
	ExpectedEpoch   int64                 `json:"expectedEpoch,omitempty"`
	Language        string                `json:"language,omitempty"`
	Workflow        string                `json:"workflow,omitempty"`
	Direction       string                `json:"direction,omitempty"`
	Size            string                `json:"size,omitempty"`
	Filters         *PracticeFilterValues `json:"filters,omitempty"`
	Attempt         pgtype.UUID           `json:"attempt,omitzero"`
	Rating          string                `json:"rating,omitempty"`
}

func canonicalIDs(ids []pgtype.UUID) []pgtype.UUID {
	out := append([]pgtype.UUID(nil), ids...)
	slices.SortFunc(out, func(a, b pgtype.UUID) int { return bytes.Compare(a.Bytes[:], b.Bytes[:]) })
	return out
}

func validPracticeIDs(ids []pgtype.UUID) bool {
	for i, id := range ids {
		if !id.Valid || (i > 0 && id == ids[i-1]) {
			return false
		}
	}
	return true
}

func (c PracticeCommand) canonical() (PracticeCommand, string, error) {
	if !c.Key.Valid || !c.SessionID.Valid {
		return c, "", practice.ErrInvalidConfig
	}
	intent := practiceIntentV1{Version: 1, Operation: c.Operation, Session: c.SessionID, Key: c.Key}
	switch c.Operation {
	case PracticeStart:
		if c.Config == nil || !c.Config.Valid() {
			return c, "", practice.ErrInvalidConfig
		}
		cfg := *c.Config
		cfg.Topics, cfg.Items = canonicalIDs(cfg.Topics), canonicalIDs(cfg.Items)
		if !validPracticeIDs(cfg.Topics) || !validPracticeIDs(cfg.Items) {
			return c, "", practice.ErrInvalidConfig
		}
		c.Config = &cfg
		intent.Language, intent.Workflow, intent.Direction, intent.Size = cfg.Language, cfg.Workflow, cfg.Direction, cfg.Size
		if cfg.Workflow == practice.Custom {
			f := practiceFiltersFor(cfg)
			intent.Filters = &f
		}
	case PracticeTakeover:
		if c.ExpectedVersion < 1 || c.ExpectedControllerEpoch < 1 {
			return c, "", practice.ErrInvalidConfig
		}
		intent.ExpectedVersion, intent.ExpectedEpoch = c.ExpectedVersion, c.ExpectedControllerEpoch
	case PracticeReveal, PracticeRate, PracticeUndo:
		if !c.AttemptID.Valid || (c.Operation == PracticeRate && practiceRatings[c.Rating] == 0) ||
			(c.Operation != PracticeRate && c.Rating != "") {
			return c, "", practice.ErrInvalidConfig
		}
		intent.Attempt, intent.Rating = c.AttemptID, c.Rating
		fallthrough
	case PracticePause, PracticeResume, PracticeEnd, PracticeCloseResults:
		if c.ExpectedVersion < 1 || !c.ControllerToken.Valid {
			return c, "", practice.ErrInvalidConfig
		}
		intent.ExpectedVersion, intent.ControllerToken = c.ExpectedVersion, c.ControllerToken
	default:
		return c, "", practice.ErrInvalidConfig
	}
	// The original Start key is part of its durable proof of controller issuance.
	payload, err := json.Marshal(intent)
	if err != nil {
		return c, "", err
	}
	digest := sha256.Sum256(payload)
	return c, hex.EncodeToString(digest[:]), nil
}

type PracticeSessionState struct {
	Record   queries.PracticeSession
	Filters  PracticeFilterValues
	Progress queries.GetPracticeProgressRow
	Card     queries.PracticeSessionCard
}

type PracticeApplied struct {
	Session PracticeSessionState
	Version int64
	Token   pgtype.UUID
}

func decodePracticeFilters(s queries.PracticeSession) (PracticeFilterValues, error) {
	var f storedPracticeFilters
	if err := json.Unmarshal(s.Filters, &f); err != nil {
		return f.PracticeFilterValues, err
	}
	if f.Version != 0 && f.Version != 1 {
		return f.PracticeFilterValues, errors.New("unknown practice filter version")
	}
	if s.Workflow == practice.Custom && f.Status == "" {
		f.Status = "LEARNING"
	}
	f.TopicIDs, f.LibraryItemIDs = canonicalIDs(f.TopicIDs), canonicalIDs(f.LibraryItemIDs)
	c := practice.DefaultConfig(s.LanguageCode, s.Workflow)
	c.Direction, c.Size = s.Direction, s.RequestedSize
	if s.Workflow == practice.Custom {
		c.Status = f.Status
	} else if f.Status != "" {
		return f.PracticeFilterValues, errors.New("invalid stored Daily status filter")
	}
	c.Topics, c.Items, c.MinimumFailures = f.TopicIDs, f.LibraryItemIDs, f.MinimumFailures
	if !c.Valid() || !validPracticeIDs(f.TopicIDs) || !validPracticeIDs(f.LibraryItemIDs) {
		return f.PracticeFilterValues, errors.New("invalid stored practice configuration")
	}
	return f.PracticeFilterValues, nil
}

func loadPracticeState(ctx context.Context, q *queries.Queries, s queries.PracticeSession) (PracticeSessionState, error) {
	state := PracticeSessionState{Record: s}
	var err error
	state.Filters, err = decodePracticeFilters(s)
	if err != nil {
		return state, err
	}
	state.Progress, err = q.GetPracticeProgress(ctx, s.ID)
	// Retain deferred retry rows for Undo, but a terminal session has no work.
	if s.EndedAt.Valid {
		state.Progress.PendingRetries = 0
	}
	if err == nil && s.CurrentCardID.Valid {
		state.Card, err = q.GetPracticeDisplayCard(ctx, queries.GetPracticeDisplayCardParams{ID: s.CurrentCardID, SessionID: s.ID})
	}
	return state, err
}

func (s Library) CurrentPractice(ctx context.Context) (*queries.GetUnfinishedPracticeRow, error) {
	row, err := queries.New(s.Pool).GetUnfinishedPractice(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &row, err
}

type PracticeReconciliation struct {
	Key               pgtype.UUID         `json:"mutationKey"`
	AppliedVersion    *int64              `json:"appliedVersion"`
	OriginalAttemptID pgtype.UUID         `json:"originalAttemptId,omitzero"`
	OriginalRating    string              `json:"originalRating,omitempty"`
	Correction        *PracticeCorrection `json:"correction,omitempty"`
}

type PracticeCorrection struct {
	AttemptID pgtype.UUID `json:"attemptId"`
	Version   int64       `json:"version"`
	Rating    pgtype.Text `json:"rating"`
}

func (s Library) ReadPractice(ctx context.Context, id, key pgtype.UUID) (state PracticeSessionState, outcome PracticeReconciliation, err error) {
	outcome.Key = key
	err = pgx.BeginTxFunc(ctx, s.Pool, practiceReadOptions, func(tx pgx.Tx) error {
		q := queries.New(tx)
		row, err := q.GetPracticeSession(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return &PracticeConflict{Code: "SESSION_NOT_FOUND"}
		}
		if err != nil {
			return err
		}
		state, err = loadPracticeState(ctx, q, row)
		if err != nil || !key.Valid {
			return err
		}
		receipt, err := q.GetPracticeReceipt(ctx, key)
		if errors.Is(err, pgx.ErrNoRows) {
			// The event outlives its receipt. Reused keys can be ambiguous.
			events, err := q.FindPracticeAssessments(ctx, queries.FindPracticeAssessmentsParams{
				SessionID: id, MutationKey: key})
			if err == nil && len(events) == 1 {
				e := events[0]
				if e.RevisionVersion == 0 {
					outcome.OriginalAttemptID, outcome.OriginalRating = e.AttemptID, e.Rating
				} else if e.RevisionVersion > 0 {
					outcome.Correction = &PracticeCorrection{AttemptID: e.AttemptID, Version: e.RevisionVersion,
						Rating: pgtype.Text{String: e.Rating, Valid: e.Rating != ""}}
				}
			}
			return err
		}
		if err == nil && receipt.SessionID == id {
			outcome.AppliedVersion = &receipt.AppliedVersion
		}
		return err
	})
	return
}

func (s Library) ApplyPractice(ctx context.Context, input PracticeCommand) (PracticeApplied, error) {
	cmd, hash, err := input.canonical()
	if err != nil {
		return PracticeApplied{}, err
	}
	// Start takes a consistent vocabulary/filter snapshot. A concurrent winner can
	// commit while this snapshot waits for the owner lock. Retry its aborted
	// transaction with a fresh snapshot before deciding conflict or replay.
	for attempt := 0; ; attempt++ {
		var result PracticeApplied
		opts := pgx.TxOptions{IsoLevel: pgx.ReadCommitted}
		if cmd.Operation == PracticeStart {
			opts.IsoLevel = pgx.RepeatableRead
		}
		err = pgx.BeginTxFunc(ctx, s.Pool, opts, func(tx pgx.Tx) error {
			var err error
			result, err = s.applyPracticeTx(ctx, tx, cmd, hash)
			return err
		})
		if err == nil {
			return result, nil
		}
		var dbErr *pgconn.PgError
		if attempt >= 3 || !errors.As(err, &dbErr) {
			return PracticeApplied{}, err
		}
		uniqueAdmission := dbErr.Code == "23505" && (dbErr.ConstraintName == "practice_sessions_pkey" ||
			dbErr.ConstraintName == "practice_one_unfinished" || dbErr.ConstraintName == "practice_mutations_pkey")
		if dbErr.Code != "40001" && dbErr.Code != "40P01" && !uniqueAdmission {
			return PracticeApplied{}, err
		}
	}
}

func (s Library) applyPracticeTx(ctx context.Context, tx pgx.Tx, c PracticeCommand, hash string) (PracticeApplied, error) {
	q := queries.New(tx)
	owner, err := q.LockOwner(ctx)
	if err != nil {
		return PracticeApplied{}, err
	}
	receipt, err := q.GetPracticeReceipt(ctx, c.Key)
	replay := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return PracticeApplied{}, err
	}
	if replay && (receipt.SessionID != c.SessionID || receipt.IntentHash != hash) {
		return PracticeApplied{}, &PracticeConflict{Code: "IDEMPOTENCY_KEY_REUSED"}
	}
	row, err := q.LockPracticeSession(ctx, queries.LockPracticeSessionParams{ID: c.SessionID, UserID: owner})
	absent := errors.Is(err, pgx.ErrNoRows)
	if err != nil && !absent {
		return PracticeApplied{}, err
	}
	if absent && (replay || c.Operation != PracticeStart) {
		return PracticeApplied{}, &PracticeConflict{Code: "SESSION_NOT_FOUND"}
	}

	applied, epoch := receipt.AppliedVersion, receipt.AppliedControllerEpoch
	if !replay {
		durableReplay := !absent && c.Operation == PracticeStart && row.StartIntentHash == hash
		switch {
		case absent:
			row, err = s.startPractice(ctx, tx, owner, c, hash)
			applied, epoch = 1, 1
		case c.Operation == PracticeStart:
			// The session outlives its receipt. A matching config can recover it
			// with a fresh key, but only its original key proves token issuance.
			filters, decodeErr := decodePracticeFilters(row)
			if decodeErr != nil {
				return PracticeApplied{}, decodeErr
			}
			if row.Workflow != c.Config.Workflow || row.Direction != c.Config.Direction || row.RequestedSize != c.Config.Size ||
				row.LanguageCode != c.Config.Language || !filters.equal(practiceFiltersFor(*c.Config)) {
				return PracticeApplied{}, sessionConflict("IDEMPOTENCY_KEY_REUSED", row)
			}
			applied, epoch = 1, 1
		default:
			row, err = s.applyPracticeTransition(ctx, q, row, c)
			applied, epoch = row.Version, row.ControllerEpoch
		}
		if err != nil {
			return PracticeApplied{}, err
		}
		if !durableReplay {
			n, err := q.SavePracticeReceipt(ctx, queries.SavePracticeReceiptParams{UserID: owner, Key: c.Key, SessionID: row.ID,
				Operation: c.Operation, IntentHash: hash, AppliedVersion: applied, AppliedControllerEpoch: epoch, AttemptID: c.AttemptID})
			if err != nil {
				return PracticeApplied{}, err
			}
			if n != 1 {
				return PracticeApplied{}, &PracticeConflict{Code: "IDEMPOTENCY_KEY_REUSED"}
			}
		}
	}
	state, err := loadPracticeState(ctx, q, row)
	result := PracticeApplied{Session: state, Version: applied}
	if row.ControllerEpoch == epoch && (c.Operation == PracticeTakeover || (c.Operation == PracticeStart && row.StartIntentHash == hash)) {
		result.Token = row.ControllerToken
	}
	return result, err
}

func practiceFiltersFor(c practice.Config) PracticeFilterValues {
	if c.Workflow == practice.Daily {
		return PracticeFilterValues{}
	}
	return PracticeFilterValues{c.Status, c.Topics, c.Items, c.MinimumFailures}
}

func (f PracticeFilterValues) equal(g PracticeFilterValues) bool {
	return f.Status == g.Status && f.MinimumFailures == g.MinimumFailures && slices.Equal(f.TopicIDs, g.TopicIDs) && slices.Equal(f.LibraryItemIDs, g.LibraryItemIDs)
}

func (s Library) startPractice(ctx context.Context, tx pgx.Tx, owner pgtype.UUID, c PracticeCommand, hash string) (queries.PracticeSession, error) {
	var row queries.PracticeSession
	q := queries.New(tx)
	active, err := q.GetUnfinishedPractice(ctx)
	if err == nil {
		return row, &PracticeConflict{"SESSION_ALREADY_EXISTS", active.ID, active.Version, active.ControllerEpoch}
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return row, err
	}
	cfg := *c.Config
	cards, err := s.SelectInitial(ctx, tx, cfg, time.Now().UTC().Truncate(time.Microsecond))
	if err != nil {
		return row, err
	}
	queue, err := practice.NewQueue(c.SessionID, cards)
	if err != nil {
		return row, err
	}
	first, _ := queue.Current()
	filters, err := json.Marshal(storedPracticeFilters{1, practiceFiltersFor(cfg)})
	if err != nil {
		return row, err
	}
	if err = q.ClosePreviousPracticeUndo(ctx, owner); err != nil {
		return row, err
	}
	row, err = q.CreatePracticeSession(ctx, queries.CreatePracticeSessionParams{ID: c.SessionID, UserID: owner, LanguageCode: cfg.Language,
		StartIntentHash: hash, Workflow: cfg.Workflow, Direction: cfg.Direction, RequestedSize: cfg.Size, Filters: filters,
		InitialSize: int32(len(cards)), CurrentAttemptID: first.ID})
	if err != nil {
		return row, err
	}
	selection := queries.InsertPracticeSelectionParams{FirstCardID: row.CurrentCardID, SessionID: row.ID,
		EntryIds: make([]pgtype.UUID, len(cards)), Directions: make([]string, len(cards))}
	for i, card := range cards {
		if err := selection.EntryIds[i].Scan(card.EntryID); err != nil {
			return row, err
		}
		selection.Directions[i] = card.Direction
	}
	n, err := q.InsertPracticeSelection(ctx, selection)
	if err == nil && n != int64(len(cards)) {
		err = &PracticeConflict{Code: "VOCABULARY_CHANGED"}
	}
	return row, err
}

func (s Library) applyPracticeTransition(ctx context.Context, q *queries.Queries, row queries.PracticeSession, c PracticeCommand) (queries.PracticeSession, error) {
	if c.Operation == PracticeTakeover {
		if c.ExpectedControllerEpoch != row.ControllerEpoch {
			return row, sessionConflict("CONTROLLER_CONFLICT", row)
		}
	} else if c.ControllerToken != row.ControllerToken {
		return row, sessionConflict("CONTROLLER_CONFLICT", row)
	}
	if c.ExpectedVersion != row.Version {
		return row, sessionConflict("VERSION_CONFLICT", row)
	}
	switch c.Operation {
	case PracticeReveal, PracticeRate:
		return s.applyPracticeAttempt(ctx, q, row, c)
	case PracticeUndo:
		return undoPracticeAttempt(ctx, q, row, c)
	case PracticePause:
		if row.Status == "ACTIVE" {
			return q.SetPracticeStatus(ctx, queries.SetPracticeStatusParams{ID: row.ID, Status: "PAUSED"})
		}
	case PracticeResume:
		if row.Status == "PAUSED" {
			return q.SetPracticeStatus(ctx, queries.SetPracticeStatusParams{ID: row.ID, Status: "ACTIVE"})
		}
	case PracticeEnd:
		if !row.EndedAt.Valid {
			if err := q.StopPracticeQueue(ctx, row.ID); err != nil {
				return row, err
			}
			return q.EndPracticeSession(ctx, row.ID)
		}
	case PracticeTakeover:
		if !row.EndedAt.Valid || row.UndoAttemptID.Valid {
			return q.RotatePracticeController(ctx, row.ID)
		}
	case PracticeCloseResults:
		if row.EndedAt.Valid {
			return q.ClosePracticeResults(ctx, row.ID)
		}
	}
	return row, sessionConflict("INVALID_SESSION_STATE", row)
}
