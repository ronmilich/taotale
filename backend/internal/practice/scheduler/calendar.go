package scheduler

import (
	"errors"
	"time"
	_ "time/tzdata" // Named installation zones also work in minimal images and on Windows.
)

type Calendar struct{ zone *time.Location }

// LocalDay is recorded on the event. Changing the installation zone affects future events.
type LocalDay struct {
	Date string `json:"date"`
	Zone string `json:"zone"`
}

func NewCalendar(zone string) (Calendar, error) {
	if zone == "" || zone == "Local" || zone == "localtime" {
		return Calendar{}, errors.New("choose an explicit IANA timezone")
	}
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return Calendar{}, err
	}
	return Calendar{zone: loc}, nil
}

func (c Calendar) DayAt(at time.Time) (LocalDay, error) {
	if c.zone == nil || !validInstant(at) {
		return LocalDay{}, ErrInvalidTime
	}
	return LocalDay{Date: at.In(c.zone).Format(time.DateOnly), Zone: c.zone.String()}, nil
}
