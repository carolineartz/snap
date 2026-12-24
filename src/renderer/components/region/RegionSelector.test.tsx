import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RegionSelector } from './RegionSelector';

function drag(from: [number, number], to: [number, number]) {
  const surface = screen.getByTestId('region-surface');
  fireEvent.pointerDown(surface, {
    button: 0,
    pointerId: 1,
    clientX: from[0],
    clientY: from[1],
  });
  fireEvent.pointerMove(surface, {
    pointerId: 1,
    clientX: to[0],
    clientY: to[1],
  });
  fireEvent.pointerUp(surface, {
    pointerId: 1,
    clientX: to[0],
    clientY: to[1],
  });
}

beforeEach(() => {
  window.history.replaceState({}, '', '/region/index.html?kind=gif');
});

afterEach(() => {
  window.history.replaceState({}, '', '/');
});

describe('RegionSelector', () => {
  it('tells the user what the drag will record', () => {
    render(<RegionSelector />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Drag to record a GIF',
    );
  });

  it('shows the size while dragging, in either direction', () => {
    render(<RegionSelector />);
    const surface = screen.getByTestId('region-surface');
    fireEvent.pointerDown(surface, {
      button: 0,
      pointerId: 1,
      clientX: 300,
      clientY: 200,
    });
    fireEvent.pointerMove(surface, {
      pointerId: 1,
      clientX: 100,
      clientY: 50,
    });
    expect(screen.getByText('200 × 150')).toBeInTheDocument();
  });

  it('sends the dragged area and switches to a frame around it', async () => {
    render(<RegionSelector />);
    drag([100, 50], [500, 350]);

    const frame = screen.getByTestId('recording-frame');
    // drawn 3pt outside the area so it isn't recorded
    expect(frame).toHaveStyle({
      left: '97px',
      top: '47px',
      width: '406px',
      height: '306px',
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(window.snap.region.select).toHaveBeenCalledWith({
        x: 100,
        y: 50,
        width: 400,
        height: 300,
      }),
    );
  });

  it('clips a drag that runs off the display', async () => {
    render(<RegionSelector />);
    drag([100, 200], [-100, -50]);

    expect(screen.getByTestId('recording-frame')).toHaveStyle({
      left: '-3px',
      width: '106px',
    });
    await waitFor(() =>
      expect(window.snap.region.select).toHaveBeenCalledWith({
        x: 0,
        y: 0,
        width: 100,
        height: 200,
      }),
    );
  });

  it('takes the whole display on a click', async () => {
    render(<RegionSelector />);
    drag([100, 50], [102, 51]);

    await waitFor(() =>
      expect(window.snap.region.select).toHaveBeenCalledWith({
        x: 0,
        y: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      }),
    );
  });

  it('cancels on Escape, once', () => {
    render(<RegionSelector />);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.snap.region.select).toHaveBeenCalledTimes(1);
    expect(window.snap.region.select).toHaveBeenCalledWith(null);
  });
});
