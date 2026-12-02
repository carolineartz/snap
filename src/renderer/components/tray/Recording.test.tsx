import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IDLE_RECORDING_STATE } from '../../../shared/recording';
import { RecordingStatus, RecordMenuButton } from './Recording';

describe('RecordMenuButton', () => {
  it('offers video and GIF with their shortcuts', async () => {
    const onStart = vi.fn();
    const user = userEvent.setup();
    render(
      <RecordMenuButton
        onStart={onStart}
        videoShortcutLabel="⌥⇧⌘5"
        gifShortcutLabel="⌥⇧⌘6"
      />,
    );

    await user.click(screen.getByLabelText('Record'));
    expect(
      screen.getByRole('menuitem', { name: 'Record video ⌥⇧⌘5' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Record GIF ⌥⇧⌘6' }));

    expect(onStart).toHaveBeenCalledWith('gif');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('RecordingStatus', () => {
  it('shows the elapsed time and stops on click', async () => {
    const onStop = vi.fn();
    const user = userEvent.setup();
    render(
      <RecordingStatus
        state={{
          phase: 'recording',
          kind: 'gif',
          startedAt: Date.now() - 65_000,
        }}
        onStop={onStop}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('GIF 1:05');
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalled();
  });

  it('says it is saving while encoding', () => {
    render(
      <RecordingStatus
        state={{ phase: 'processing', kind: 'video', startedAt: null }}
        onStop={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Saving video…');
  });

  it('renders nothing when idle', () => {
    const { container } = render(
      <RecordingStatus state={IDLE_RECORDING_STATE} onStop={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
