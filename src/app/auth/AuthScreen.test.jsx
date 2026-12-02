import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AuthScreen from './AuthScreen.jsx';

vi.mock('../../lib/db.js', () => ({
  login: vi.fn(),
  signUp: vi.fn(),
}));

describe('AuthScreen photo uploads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps supported photo data intact instead of truncating the data URL', () => {
    const dataUrl = `data:image/png;base64,${'a'.repeat(200001)}`;
    vi.stubGlobal('FileReader', class {
      readAsDataURL() {
        this.result = dataUrl;
        this.onload();
      }
    });
    const { container } = render(<AuthScreen onAuthed={() => {}} />);
    fireEvent.click(screen.getByText('New here? Sign up'));
    const file = new File(['image'], 'photo.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 1000 });

    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });

    expect(container.querySelector('img').getAttribute('src')).toBe(dataUrl);
  });

  it('rejects photos above the supported size', () => {
    const readAsDataURL = vi.fn();
    vi.stubGlobal('FileReader', class {
      readAsDataURL = readAsDataURL;
    });
    const { container } = render(<AuthScreen onAuthed={() => {}} />);
    fireEvent.click(screen.getByText('New here? Sign up'));
    const file = new File(['image'], 'large.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 150 * 1024 + 1 });

    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });

    expect(screen.getByText('Photo must be 150 KB or smaller.')).toBeInTheDocument();
    expect(readAsDataURL).not.toHaveBeenCalled();
    expect(container.querySelector('img')).toBeNull();
  });
});
