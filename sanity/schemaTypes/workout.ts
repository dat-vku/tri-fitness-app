import {defineType, defineField, defineArrayMember} from 'sanity'

export default defineType({
  name: 'workout',
  title: 'Workout',
  icon: () => '💪',
  type: 'document',
  fields: [
    defineField({
      name: 'userId',
      title: 'User ID',
      type: 'string',
      description: "Clerk user's ID who performed the workout",
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'date',
      title: 'Date',
      type: 'datetime',
      description: 'Date and time when the workout took place',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'icon',
      title: 'Icon',
      description: 'Emoji icon representing this workout',
      type: 'string',
      options: {
        list: [
          {title: 'Flex', value: '💪'},
          {title: 'Weightlifting', value: '🏋️‍♀️'},
          {title: 'Running', value: '🏃‍♂️'},
          {title: 'Cycling', value: '🚴‍♂️'},
        ],
      },
      initialValue: '💪',
    }),
    defineField({
      name: 'duration',
      title: 'Duration (minutes)',
      description: 'The total duration of the workout in minutes',
      type: 'number',
      validation: (Rule) => Rule.required().min(0),
    }),
    defineField({
      name: 'exercises',
      title: 'Workout Exercises',
      description: 'The exercises performed in this workout with sets, reps and weights',
      type: 'array',
      of: [
        defineArrayMember({
          type: 'object',
          name: 'workoutExercise',
          title: 'Workout Exercise',
          fields: [
            defineField({
              name: 'exercise',
              title: 'Exercise',
              description: 'The exercise that was performed',
              type: 'reference',
              to: [{type: 'exercise'}],
              validation: (Rule) => Rule.required(),
            }),
            defineField({
              name: 'sets',
              title: 'Sets',
              type: 'array',
              of: [
                defineArrayMember({
                  type: 'object',
                  name: 'set',
                  title: 'Set',
                  fields: [
                    defineField({
                      name: 'reps',
                      title: 'Reps',
                      type: 'number',
                      description: 'Number of repetitions for this set',
                      validation: (Rule) => Rule.integer().min(0),
                    }),
                    defineField({
                      name: 'weight',
                      title: 'Weight',
                      type: 'number',
                      description: 'Weight used for this set (leave empty if not applicable)',
                    }),
                    defineField({
                      name: 'weightUnit',
                      title: 'Weight Unit',
                      type: 'string',
                      options: {list: [
                        {title: 'lbs', value: 'lbs'},
                        {title: 'kg', value: 'kg'},
                      ]},
                      initialValue: 'lbs',
                    }),
                  ],
                  preview: {
                    select: {
                      reps: 'reps',
                      weight: 'weight',
                      unit: 'weightUnit',
                    },
                    prepare(selection) {
                      const {reps, weight, unit} = selection
                      const parts = []
                      if (reps !== undefined && reps !== null) parts.push(`${reps} reps`)
                      if (weight !== undefined && weight !== null) parts.push(`${weight} ${unit || ''}`)
                      return {
                        title: parts.length ? parts.join(' • ') : 'Set',
                      }
                    },
                  },
                }),
              ],
              validation: (Rule) => Rule.min(1).error('Add at least one set'),
            }),
          ],
          preview: {
            select: {
              title: 'exercise.name',
              sets: 'sets',
            },
            prepare(selection) {
              const {title, sets} = selection
              const parts = []
              if (Array.isArray(sets) && sets.length > 0) {
                const first = sets[0]
                const setParts = []
                if (first?.reps !== undefined && first?.reps !== null) setParts.push(`${first.reps} reps`)
                if (first?.weight !== undefined && first?.weight !== null) setParts.push(`${first.weight} ${first.weightUnit || ''}`)
                parts.push(`${sets.length} set${sets.length > 1 ? 's' : ''}`)
                if (setParts.length) parts.push(setParts.join(' • '))
              }
              return {
                title: title || 'Exercise',
                subtitle: parts.join(' • '),
              }
            },
          },
        }),
      ],
    }),
  ],
  preview: {
    select: {
      date: 'date',
      duration: 'duration',
      firstExercise: 'exercises.0.exercise.name',
      icon: 'icon',
    },
    prepare(selection) {
      const {date, duration, firstExercise, icon} = selection
      const dateTitle = date ? new Date(date).toLocaleString() : 'No date'
      const title = `${icon || ''} ${dateTitle}`.trim()
      const subtitleParts = []
      if (firstExercise) subtitleParts.push(firstExercise)
      if (duration !== undefined && duration !== null) subtitleParts.push(`${duration}m`)
      return {title, subtitle: subtitleParts.join(' • ')}
    },
  },
})
