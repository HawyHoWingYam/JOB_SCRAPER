import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CompanySummaryCard from './CompanySummaryCard';

const baseCompany = {
    id: 'company-1',
    name: 'Acme Health',
    industry: 'Healthcare',
    location: 'Hong Kong',
};

function renderCard(company = baseCompany) {
    return render(
        <CompanySummaryCard
            company={company}
            status="pending"
            statusLabel="Needs AI"
            onClick={() => {}}
        />,
    );
}

describe('CompanySummaryCard', () => {
    it('renders industry and location in their own fields', () => {
        renderCard();

        const card = screen.getByRole('button', { name: 'Open details for Acme Health' });
        expect(card.querySelector('.company-card-industry')).toHaveTextContent('Industry: Healthcare');
        expect(card.querySelector('.company-card-location')).toHaveTextContent('Location: Hong Kong');
        expect(card.querySelector('.company-card-industry')).not.toHaveTextContent('Hong Kong');
    });

    it('uses independent fallbacks when either field is unavailable', () => {
        renderCard({ ...baseCompany, industry: null, location: '' });

        const card = screen.getByRole('button', { name: 'Open details for Acme Health' });
        expect(card.querySelector('.company-card-industry')).toHaveTextContent('Industry unavailable');
        expect(card.querySelector('.company-card-location')).toHaveTextContent('Location unavailable');
    });
});
