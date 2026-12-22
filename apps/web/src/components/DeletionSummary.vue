<script setup lang="ts">
import { formatTime, type DeletionMatch, type DeletionPlan } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { useFormat } from '@/composables/useFormat.ts';

/** What deleting does, and what is kept. Without a plan, only what is kept. */
defineProps<{ plan?: DeletionPlan }>();
const { t } = useI18n();
const { shortDay, price } = useFormat();

const matchText = (match: DeletionMatch) => `${shortDay(match.date)}, ${formatTime(match.start)}, ${match.clubName}`;
function moneyText(item: { refund: number; charge?: number; keepsPayment: boolean }): string {
  return [
    item.refund > 0 && t('deleteAccount.refund', { amount: price(item.refund) }),
    item.keepsPayment && t('deleteAccount.keeps'),
    !!item.charge && t('deleteAccount.charge', { amount: price(item.charge) }),
  ]
    .filter(Boolean)
    .join(' ');
}
</script>

<template>
  <div>
    <template v-if="plan">
      <section v-if="plan.cancels.length > 0">
        <h3>{{ $t('deleteAccount.cancels') }}</h3>
        <ul>
          <li v-for="item in plan.cancels" :key="item.id">
            {{ matchText(item) }}
            <span v-if="moneyText(item)" class="money">{{ moneyText(item) }}</span>
          </li>
        </ul>
      </section>
      <section v-if="plan.leaves.length > 0">
        <h3>{{ $t('deleteAccount.leaves') }}</h3>
        <ul>
          <li v-for="item in plan.leaves" :key="item.id">
            {{ matchText(item) }}
            <span v-if="moneyText(item)" class="money">{{ moneyText(item) }}</span>
          </li>
        </ul>
      </section>
      <section v-if="plan.owed.length > 0">
        <h3>{{ $t('deleteAccount.owed') }}</h3>
        <ul>
          <li v-for="item in plan.owed" :key="item.id">
            {{ matchText(item) }}
            <span class="money">{{ $t('deleteAccount.owes', { amount: price(item.amount) }) }}</span>
          </li>
        </ul>
      </section>
    </template>
    <section>
      <h3>{{ $t('deleteAccount.keptTitle') }}</h3>
      <ul class="text-muted">
        <li>{{ $t('deleteAccount.keptPayments') }}</li>
        <li>{{ $t('deleteAccount.keptMessages') }}</li>
        <li>{{ $t('deleteAccount.keptReports') }}</li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
section {
  margin-bottom: 16px;
}
h3 {
  margin-bottom: 4px;
  font-weight: 650;
}
ul {
  margin: 0;
  padding-left: 20px;
  list-style: disc;
}
li {
  margin-block: 4px;
  overflow-wrap: anywhere;
}
.money {
  display: block;
  color: var(--c-text-muted);
}
</style>
